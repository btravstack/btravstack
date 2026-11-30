import { generateKeyPairSync, randomUUID, sign, webcrypto } from "node:crypto";
import { mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  CreateAliasCommand,
  CreateKeyCommand,
  DescribeKeyCommand,
  DisableKeyCommand,
  KMSClient,
  ScheduleKeyDeletionCommand,
  type KeyMetadata,
} from "@aws-sdk/client-kms";
import { Env, type ConfigInvalid, type Environment } from "@btravstack/config";
import { Clock, Observers, type Operation, type Settle, type Settled } from "@btravstack/core";
import { Module, Provider, type Context } from "@btravstack/di";
import { createFakeClock, type FakeClock } from "@btravstack/testing";
import { fromSafePromise, type AsyncResult } from "unthrown";
import { inject, test } from "vitest";

import { EnvelopeKeys } from "../keys.js";
import { kmsKeys, type KmsKeysOptions } from "../kms.js";
import {
  TransitToken,
  transitKeys,
  transitTokenFile,
  type transitJwtLogin,
  type TransitKeysOptions,
  type TransitTokenService,
} from "../transit.js";

/** The alias prefix every KMS test's owners share; the owner part is a UUID, so tests never meet. */
export const ALIAS_PREFIX = "alias/btravstack-test-";
/** The Transit key prefix every test's owners share, on the same terms. */
export const KEY_PREFIX = "btravstack-test-";

/** One operation an observer was handed, with how it settled. */
export type Observation = {
  readonly operation: Operation;
  settled?: Settled;
};

/** A graph around one adapter, over the fixtures' clock and observer, run for the length of `body`. */
export type Keys<Options> = <T, E>(
  options: Options & { readonly env: Environment },
  body: (ctx: Context<EnvelopeKeys>) => AsyncResult<T, E>,
) => AsyncResult<T, E | ConfigInvalid>;

type Shared = {
  readonly clock: FakeClock;
  /** Every operation the adapter reported, in order. */
  readonly observations: Observation[];
  readonly recorder: (operation: Operation) => Settle;
};

/** What the contract every adapter keeps is written against: `contract.ts` names nothing else. */
export type ContractFixtures = Shared & {
  /** The environment a deployment against the test backend sets. */
  readonly env: Environment;
  /** The same deployment, pointed at an address nothing listens on. */
  readonly unreachable: Environment;
  readonly keys: Keys<{ readonly cacheTtlMs?: number }>;
  /** Mints an owner with a key of its own in the backend. */
  readonly owner: () => Promise<{ readonly owner: string }>;
};

/**
 * The extended `it` of either adapter, as the contract takes it: a call, and
 * no more of vitest's `TestAPI`, which does not narrow from one adapter's
 * fixtures to the ones both have.
 */
export type ContractIt = (
  name: string,
  body: (fixtures: ContractFixtures) => Promise<void>,
) => void;

/** What every spec here shares; each adapter's `it` extends it with its own backend. */
export const it = test.extend<Shared>({
  // oxlint-disable-next-line no-empty-pattern -- vitest's fixture signature: one that names no other fixture still takes the destructured first parameter
  clock: async ({}, use) => {
    await use(createFakeClock());
  },
  // oxlint-disable-next-line no-empty-pattern -- see above
  observations: async ({}, use) => {
    await use([]);
  },
  recorder: async ({ observations }, use) => {
    await use((operation) => {
      const observation: Observation = { operation };
      observations.push(observation);
      return (settled) => {
        observation.settled = settled;
      };
    });
  },
});

/** An owner with a KMS key of its own under `<ALIAS_PREFIX><owner>`, and what the emulator can do to that key. */
export type KmsOwner = {
  readonly owner: string;
  readonly disable: () => Promise<void>;
  readonly scheduleDeletion: () => Promise<void>;
  readonly metadata: () => Promise<KeyMetadata | undefined>;
};

export type KmsFixtures = {
  readonly env: Environment;
  readonly unreachable: Environment;
  readonly keys: Keys<KmsKeysOptions>;
  readonly owner: () => Promise<KmsOwner>;
};

/** `kmsKeys()` against the gate's KMS emulator. */
export const kmsIt = it.extend<KmsFixtures>({
  // oxlint-disable-next-line no-empty-pattern -- see above
  env: async ({}, use) => {
    await use({
      KEYS_KMS_REGION: "us-east-1",
      KEYS_KMS_ALIAS_PREFIX: ALIAS_PREFIX,
      KEYS_KMS_ENDPOINT: inject("__TESTCONTAINERS_KMS_ENDPOINT__"),
    });
  },
  unreachable: async ({ env }, use) => {
    await use({ ...env, KEYS_KMS_ENDPOINT: "http://127.0.0.1:1" });
  },
  keys: async ({ clock, recorder }, use) => {
    await use(({ env, ...options }, body) =>
      Module.scoped(
        Module("Keys")({
          imports: [kmsKeys(options)],
          provides: [
            Provider(Env)({ inject: {}, value: env }),
            Provider(Clock)({ inject: {}, value: clock }),
            Provider.member(Observers)({ inject: {}, value: recorder }),
          ],
          exports: [EnvelopeKeys],
        }),
        body,
      ),
    );
  },
  // oxlint-disable-next-line no-empty-pattern -- see above
  owner: async ({}, use) => {
    const kms = new KMSClient({
      region: "us-east-1",
      endpoint: inject("__TESTCONTAINERS_KMS_ENDPOINT__"),
    });
    await use(async () => {
      const owner = randomUUID();
      const { KeyMetadata: key } = await kms.send(new CreateKeyCommand({}));
      const KeyId = key?.KeyId;
      await kms.send(
        new CreateAliasCommand({ AliasName: `${ALIAS_PREFIX}${owner}`, TargetKeyId: KeyId }),
      );
      return {
        owner,
        disable: async () => {
          await kms.send(new DisableKeyCommand({ KeyId }));
        },
        scheduleDeletion: async () => {
          await kms.send(new ScheduleKeyDeletionCommand({ KeyId, PendingWindowInDays: 7 }));
        },
        metadata: async () => (await kms.send(new DescribeKeyCommand({ KeyId }))).KeyMetadata,
      };
    });
    kms.destroy();
  },
});

/** An owner with a Transit key of its own under `<KEY_PREFIX><owner>`, and what an operator can do to that key. */
export type TransitOwner = {
  readonly owner: string;
  /** OpenBao's recoverable deletion. */
  readonly softDelete: () => Promise<void>;
  /** Rotates the key and stops it decrypting what its first version wrapped. */
  readonly retire: () => Promise<void>;
  readonly exists: () => Promise<boolean>;
};

/** What a root token does to the server on a test's behalf: the status and the parsed body. */
export type Admin = (
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
) => Promise<{ readonly status: number; readonly body: unknown }>;

/** A JWT auth mount of a test's own, one role on it, and a file holding a JWT that role accepts. */
export type JwtAuth = {
  readonly mount: string;
  readonly role: string;
  readonly jwtFile: string;
};

/** A local server that is not OpenBao: one address never answers, the other answers a redirect. */
export type Stub = { readonly silent: string; readonly redirecting: string };

/** A graph around one {@link TransitToken} provider, over the fixtures' clock, run for the length of `body`. */
export type Tokens = <T, E>(
  provider: ReturnType<typeof transitTokenFile> | ReturnType<typeof transitJwtLogin>,
  env: Environment,
  body: (source: TransitTokenService) => AsyncResult<T, E>,
) => AsyncResult<T, E | ConfigInvalid>;

export type TransitFixtures = {
  readonly admin: Admin;
  /** A token under `policy`, as a platform would write it to a file; the path is answered. */
  readonly tokenFile: (policy?: string) => Promise<string>;
  readonly env: Environment;
  readonly unreachable: Environment;
  /** `token` replaces the token file as the adapter's {@link TransitToken}. */
  readonly keys: Keys<TransitKeysOptions & { readonly token?: TransitTokenService }>;
  readonly owner: (options?: { readonly derived?: boolean }) => Promise<TransitOwner>;
  readonly jwtAuth: () => Promise<JwtAuth>;
  readonly stub: Stub;
  readonly tokens: Tokens;
};

/**
 * What the reference page tells a deployment to grant, so the suite proves
 * that policy is enough: the adapter under test never holds the root token.
 */
const POLICY = [
  `path "transit/datakey/wrapped/${KEY_PREFIX}*" { capabilities = ["update"] }`,
  `path "transit/decrypt/${KEY_PREFIX}*" { capabilities = ["update"] }`,
  `path "transit/keys/${KEY_PREFIX}*" { capabilities = ["read", "update", "delete"] }`,
].join("\n");

/** `transitKeys()` against the gate's OpenBao. */
export const transitIt = it.extend<TransitFixtures>({
  // oxlint-disable-next-line no-empty-pattern -- see above
  admin: async ({}, use) => {
    await use(async (method, path, body) => {
      const response = await fetch(`${inject("__TESTCONTAINERS_OPENBAO_ADDRESS__")}/v1/${path}`, {
        method,
        headers: { "X-Vault-Token": inject("__TESTCONTAINERS_OPENBAO_ROOT_TOKEN__") },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      return { status: response.status, body: text === "" ? undefined : JSON.parse(text) };
    });
  },
  tokenFile: async ({ admin }, use) => {
    await use(async (policy = POLICY) => {
      const name = `btravstack-test-${randomUUID()}`;
      await admin("PUT", `sys/policies/acl/${name}`, { policy });
      const created = await admin("POST", "auth/token/create", {
        policies: [name],
        no_default_policy: true,
        ttl: "1h",
      });
      const { auth } = created.body as { readonly auth: { readonly client_token: string } };
      const file = join(await mkdtemp(join(tmpdir(), "btravstack-keys-")), "token");
      await writeFile(file, `${auth.client_token}\n`);
      return file;
    });
  },
  env: async ({ tokenFile }, use) => {
    await use({
      KEYS_TRANSIT_ADDRESS: inject("__TESTCONTAINERS_OPENBAO_ADDRESS__"),
      KEYS_TRANSIT_KEY_PREFIX: KEY_PREFIX,
      KEYS_TRANSIT_TOKEN_FILE: await tokenFile(),
    });
  },
  unreachable: async ({ env }, use) => {
    await use({ ...env, KEYS_TRANSIT_ADDRESS: "http://127.0.0.1:1" });
  },
  keys: async ({ clock, recorder }, use) => {
    await use(({ env, token, ...options }, body) =>
      Module.scoped(
        Module("Keys")({
          imports: [transitKeys(options)],
          provides: [
            Provider(Env)({ inject: {}, value: env }),
            Provider(Clock)({ inject: {}, value: clock }),
            Provider.member(Observers)({ inject: {}, value: recorder }),
            token === undefined
              ? transitTokenFile()
              : Provider(TransitToken)({ inject: {}, value: token }),
          ],
          exports: [EnvelopeKeys],
        }),
        body,
      ),
    );
  },
  owner: async ({ admin }, use) => {
    await use(async ({ derived = true } = {}) => {
      const owner = randomUUID();
      const key = `transit/keys/${KEY_PREFIX}${owner}`;
      await admin("POST", key, { type: "aes256-gcm96", derived });
      return {
        owner,
        softDelete: async () => {
          await admin("DELETE", `${key}/soft-delete`);
        },
        retire: async () => {
          await admin("POST", `${key}/rotate`);
          await admin("POST", `${key}/config`, { min_decryption_version: 2 });
        },
        exists: async () => (await admin("GET", key)).status === 200,
      };
    });
  },
  jwtAuth: async ({ admin }, use) => {
    await use(async () => {
      const mount = `jwt-${randomUUID()}`;
      const policy = `btravstack-test-${randomUUID()}`;
      const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
      await admin("POST", `sys/auth/${mount}`, { type: "jwt" });
      await admin("POST", `auth/${mount}/config`, {
        jwt_validation_pubkeys: [publicKey.export({ type: "spki", format: "pem" })],
      });
      await admin("PUT", `sys/policies/acl/${policy}`, { policy: POLICY });
      await admin("POST", `auth/${mount}/role/keys`, {
        role_type: "jwt",
        user_claim: "sub",
        bound_audiences: ["openbao"],
        token_policies: [policy],
        token_ttl: "10m",
      });
      const encoded = (value: unknown): string =>
        Buffer.from(JSON.stringify(value)).toString("base64url");
      const now = Math.floor(Date.now() / 1_000);
      // An hour either side: the container's clock is not this machine's.
      const signing = `${encoded({ alg: "ES256", typ: "JWT" })}.${encoded({
        sub: "system:serviceaccount:tests:keys",
        aud: "openbao",
        nbf: now - 3_600,
        exp: now + 3_600,
      })}`;
      const signature = sign("sha256", Buffer.from(signing), {
        key: privateKey,
        dsaEncoding: "ieee-p1363",
      }).toString("base64url");
      const jwtFile = join(await mkdtemp(join(tmpdir(), "btravstack-keys-")), "jwt");
      await writeFile(jwtFile, `${signing}.${signature}\n`);
      return { mount, role: "keys", jwtFile };
    });
  },
  // oxlint-disable-next-line no-empty-pattern -- see above
  stub: async ({}, use) => {
    const server = createServer((request, response) => {
      if (request.url?.startsWith("/redirecting/") === true) {
        response.writeHead(307, { location: "http://127.0.0.1:1/elsewhere" }).end();
      }
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await use({ silent: `${origin}/silent`, redirecting: `${origin}/redirecting` });
    server.closeAllConnections();
    server.close();
  },
  tokens: async ({ clock }, use) => {
    await use((provider, env, body) =>
      Module.scoped(
        Module("Tokens")({
          provides: [
            Provider(Env)({ inject: {}, value: env }),
            Provider(Clock)({ inject: {}, value: clock }),
            provider,
          ],
          exports: [TransitToken],
        }),
        (ctx) => body(ctx.get(TransitToken)),
      ),
    );
  },
});

/** One fixed message signed with an HMAC key, in hex: two keys are the same key exactly when their signatures agree. */
export const signature = (key: webcrypto.CryptoKey): AsyncResult<string, never> =>
  fromSafePromise(webcrypto.subtle.sign("HMAC", key, new TextEncoder().encode("a message"))).map(
    (signed) => Buffer.from(signed).toString("hex"),
  );
