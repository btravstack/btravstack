import { readFile } from "node:fs/promises";

import {
  Config,
  Env,
  cleartext,
  cleartextRefused,
  type ConfigInvalid,
  type EnvReading,
} from "@btravstack/config";
import { Clock, Observers, noObserverMember, type ClockService } from "@btravstack/core";
import { Module, Port, Provider, type ServiceOf } from "@btravstack/di";
import {
  Err,
  ErrAsync,
  Ok,
  OkAsync,
  P,
  TaggedError,
  fromPromise,
  type AsyncResult,
  type Result,
} from "unthrown";

import { cacheTtl, envelopeKeys, type KeyService } from "./envelope.js";
import { EnvelopeKeys, KeyErased, KeysUnavailable } from "./keys.js";

/** No token could be obtained: the file is unreadable, or the login was refused or could not be asked. */
export class TransitTokenUnavailable extends TaggedError("TransitTokenUnavailable")<{
  readonly cause: unknown;
}> {
  override message = "no token for the Transit engine could be obtained";
}

export type TransitTokenService = {
  /**
   * The token the next request about `owner` is sent with, asked before every
   * request: keeping one until it expires, and sharing one login between
   * callers, is the provider's. A provider with one identity for the whole
   * process ignores `owner`; one that scopes access per owner answers a token
   * whose policy covers that owner's key alone.
   */
  readonly token: (owner: string) => AsyncResult<string, TransitTokenUnavailable>;
};

/**
 * The credential `transitKeys()` reaches the Transit engine with, as a
 * dependency the application's root supplies: {@link transitTokenFile},
 * {@link transitJwtLogin}, or a provider of its own. A token that cannot be
 * obtained is a `KeysUnavailable`, never an erasure.
 */
export class TransitToken extends Port("TransitToken")<TransitTokenService> {}

/**
 * What the service answered when it was neither the answer asked for nor an
 * erasure: the `cause` a `KeysUnavailable` or a {@link TransitTokenUnavailable}
 * carries. `403` is a token the policy does not cover, or one it revoked.
 */
class TransitRefused extends TaggedError("TransitRefused")<{
  readonly status: number;
  readonly errors: readonly string[];
}> {
  override message = "the Transit engine refused the request";
}

type Endpoint = { readonly address: string; readonly timeoutMs: number };
type Answer = { readonly status: number; readonly body: unknown };

const timeout = (pin: number | undefined) =>
  Config.pinned(pin, Config.integer("KEYS_TRANSIT_TIMEOUT_MS", { default: 10_000, min: 1 }));

/** A cleartext address off loopback is refused at boot: the token and every root key would cross it in the open. */
const secured =
  (port: string, on: string, allowed: boolean | undefined) =>
  <C extends Endpoint>(config: C): Result<C, ConfigInvalid> =>
    cleartext(config.address, allowed ?? false) === "refused"
      ? Err(
          cleartextRefused({
            port,
            variable: "KEYS_TRANSIT_ADDRESS",
            option: "allowInsecureAddress",
            on,
            what: "it sends the token and every unwrapped key in the open",
          }),
        )
      : Ok(config);

const ask = async (
  endpoint: Endpoint,
  method: "GET" | "POST" | "DELETE",
  path: string,
  token: string | undefined,
  body?: unknown,
): Promise<Answer> => {
  const response = await fetch(`${endpoint.address.replace(/\/+$/, "")}/v1/${path}`, {
    method,
    headers: token === undefined ? {} : { "X-Vault-Token": token },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    // A redirect would carry the token to wherever the answer points.
    redirect: "error",
    signal: AbortSignal.timeout(endpoint.timeoutMs),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? undefined : JSON.parse(text) };
};

const field = (value: unknown, key: string): unknown =>
  (Object(value) as Readonly<Record<string, unknown>>)[key];

const refused = (answer: Answer): TransitRefused => {
  const errors = field(answer.body, "errors");
  return new TransitRefused({
    status: answer.status,
    errors: Array.isArray(errors) ? errors.map(String) : [],
  });
};

/**
 * How long before its stated expiry a login's token stops being handed out,
 * capped at half its lifetime: it must outlive the request it rides.
 */
const SKEW_MS = 60_000;

/**
 * {@link TransitToken} from a file something else keeps fresh: an OpenBao or
 * Vault agent's sink, or a volume a platform projects.
 *
 * ```ts
 * Module("Keys")({ imports: [transitKeys()], provides: [transitTokenFile()] });
 * ```
 *
 * The file named by `KEYS_TRANSIT_TOKEN_FILE` is read for every request, so a
 * rotated token is the next request's; renewing it is the writer's.
 */
export const transitTokenFile = (): Provider<
  TransitToken,
  ConfigInvalid,
  EnvReading<"KEYS_TRANSIT_TOKEN_FILE", never>
> =>
  Provider(TransitToken)({
    inject: { env: Config.env(tokenFile) },
    make: ({ env }) =>
      Config.parse(
        "TransitTokenFile",
        tokenFile,
      )(env).map(({ file }): TransitTokenService => ({
        token: () =>
          fromPromise(
            readFile(file, "utf8"),
            (cause) => new TransitTokenUnavailable({ cause }),
          ).map((token) => token.trim()),
      })),
  });

const tokenFile = Config.object({ file: Config.string("KEYS_TRANSIT_TOKEN_FILE") });

/** What {@link transitJwtLogin} is handed. Each value option pins the variable named beside it. */
export type TransitJwtLoginOptions = {
  /**
   * Pins `KEYS_TRANSIT_LOGIN_MOUNT` (default `kubernetes`): the auth method's
   * mount. The Kubernetes and the JWT methods take the same login.
   */
  readonly mount?: string;
  /**
   * Pins `KEYS_TRANSIT_LOGIN_JWT_FILE` (default the pod's projected
   * service-account token): the JWT presented, read at each login.
   */
  readonly jwtFile?: string;
  /** As {@link TransitKeysOptions.allowInsecureAddress}: the login sends the JWT there. */
  readonly allowInsecureAddress?: boolean;
};

/**
 * {@link TransitToken} by logging in with a JWT, the pod's service-account
 * token by default: `POST auth/<mount>/login` with `{ role, jwt }`, which the
 * Kubernetes and the JWT auth methods both answer.
 *
 * ```ts
 * Module("Keys")({ imports: [transitKeys()], provides: [transitJwtLogin()] });
 * ```
 *
 * The role is `KEYS_TRANSIT_LOGIN_ROLE`. The token is kept until a minute
 * before its lease ends (half the lease, if that is shorter), then asked
 * again with the JWT as the file holds it by then; callers asking during a
 * login share it, and a failed login is never kept.
 */
export const transitJwtLogin = (
  options: TransitJwtLoginOptions = {},
): Provider<
  TransitToken,
  ConfigInvalid,
  | EnvReading<
      "KEYS_TRANSIT_ADDRESS" | "KEYS_TRANSIT_LOGIN_ROLE",
      "KEYS_TRANSIT_LOGIN_MOUNT" | "KEYS_TRANSIT_LOGIN_JWT_FILE" | "KEYS_TRANSIT_TIMEOUT_MS"
    >
  | Clock
> => {
  const schema = Config.object({
    address: Config.url("KEYS_TRANSIT_ADDRESS"),
    timeoutMs: timeout(undefined),
    mount: Config.pinned(
      options.mount,
      Config.string("KEYS_TRANSIT_LOGIN_MOUNT", { default: "kubernetes" }),
    ),
    role: Config.string("KEYS_TRANSIT_LOGIN_ROLE"),
    jwtFile: Config.pinned(
      options.jwtFile,
      Config.string("KEYS_TRANSIT_LOGIN_JWT_FILE", {
        default: "/var/run/secrets/kubernetes.io/serviceaccount/token",
      }),
    ),
  });
  return Provider(TransitToken)({
    inject: { env: Config.env(schema), clock: Clock },
    make: ({ env, clock }) =>
      Config.parse(
        "TransitJwtLogin",
        schema,
      )(env)
        .flatMap(secured("TransitJwtLogin", "transitJwtLogin()", options.allowInsecureAddress))
        .map((config) => jwtLogin(config, clock)),
  });
};

const jwtLogin = (
  config: Endpoint & { readonly mount: string; readonly role: string; readonly jwtFile: string },
  clock: ClockService,
): TransitTokenService => {
  let kept:
    | { readonly token: string; readonly asked: Temporal.Instant; readonly reuseMs: number }
    | undefined;
  let inFlight: AsyncResult<string, TransitTokenUnavailable> | undefined;

  const login = (): AsyncResult<string, TransitTokenUnavailable> => {
    const asked = clock.now();
    const loggingIn = fromPromise(
      readFile(config.jwtFile, "utf8").then((jwt) =>
        ask(config, "POST", `auth/${config.mount}/login`, undefined, {
          role: config.role,
          jwt: jwt.trim(),
        }),
      ),
      (cause) => new TransitTokenUnavailable({ cause }),
    )
      .flatMap((answer) => {
        const auth = field(answer.body, "auth");
        const lifetimeMs = Number(field(auth, "lease_duration")) * 1_000;
        return answer.status === 200
          ? Ok({
              token: field(auth, "client_token") as string,
              asked,
              reuseMs: lifetimeMs - Math.min(SKEW_MS, lifetimeMs / 2),
            })
          : Err(new TransitTokenUnavailable({ cause: refused(answer) }));
      })
      .tap((entry) => {
        inFlight = undefined;
        kept = entry;
      })
      .tapFailure(() => {
        inFlight = undefined;
      })
      .map((entry) => entry.token);
    inFlight = loggingIn;
    return loggingIn;
  };

  return {
    token: () =>
      kept !== undefined && clock.now().since(kept.asked).total("milliseconds") < kept.reuseMs
        ? OkAsync(kept.token)
        : (inFlight ?? login()),
  };
};

/** What the graph bound from the environment for the Transit adapter. */
class TransitKeysConfig extends Port("TransitKeysConfig")<
  Endpoint & {
    readonly mount: string;
    readonly keyPrefix: string;
    readonly cacheTtlMs: number;
  }
> {}

/** What {@link transitKeys} is handed. Each value option pins the variable named beside it. */
export type TransitKeysOptions = {
  /** Pins `KEYS_TRANSIT_MOUNT` (default `transit`): where the Transit engine is mounted. */
  readonly mount?: string;
  /**
   * Pins `KEYS_CACHE_TTL_MS` (default `300000`, five minutes): how long an
   * unwrapped root key is kept. It bounds two things at once: the decrypt
   * requests, one per generation per process per TTL, and how long a process
   * that did not erase an owner keeps serving that owner's keys after it was
   * erased. `0` keeps nothing.
   */
  readonly cacheTtlMs?: number;
  /**
   * Pins `KEYS_TRANSIT_TIMEOUT_MS` (default `10000`): how long one request
   * may take before it is a `KeysUnavailable`.
   */
  readonly timeoutMs?: number;
  /**
   * Talk to an `http:` address that is NOT on a loopback host. Default
   * `false`, and a `ConfigInvalid` at boot without it: the token and every
   * unwrapped root key cross the wire in the open. An option rather than a
   * variable, because its silent change is a security regression.
   */
  readonly allowInsecureAddress?: boolean;
};

/** The variables {@link transitKeys} reads: two required, the rest defaulted or pinnable. */
export type TransitKeysEnv = EnvReading<
  "KEYS_TRANSIT_ADDRESS" | "KEYS_TRANSIT_KEY_PREFIX",
  "KEYS_TRANSIT_MOUNT" | "KEYS_TRANSIT_TIMEOUT_MS" | "KEYS_CACHE_TTL_MS"
>;

/**
 * `EnvelopeKeys` over the Transit secrets engine of OpenBao or HashiCorp
 * Vault, with one Transit key per owner, named
 * `<KEYS_TRANSIT_KEY_PREFIX><owner>` and created with `derived=true`.
 *
 * ```ts
 * Module("Documents")({
 *   imports: [transitKeys()],
 *   provides: [transitJwtLogin(), sealer],
 * });
 * ```
 *
 * - **Configured from `KEYS_TRANSIT_ADDRESS` and `KEYS_TRANSIT_KEY_PREFIX`**
 *   (`tenant-` say), and the pinnable variables of {@link TransitKeysOptions}.
 * - **The token is a dependency**: the root supplies {@link TransitToken},
 *   asked before every request with the owner the request is about.
 * - **A generation is a wrapped data key**: `provision` asks
 *   `datakey/wrapped` for a 256-bit key under the owner's key, and `rootKey`
 *   unwraps it with `decrypt`, both with the derivation context
 *   `["<owner>","<keyId>"]`, so a blob handed in for another owner or key id
 *   fails authentication rather than being unwrapped. Only a derived key
 *   binds its context, so `provision` reads the key first and refuses one
 *   that is not.
 * - **Erasure is one key deletion, at once**: `erase` sets the key's
 *   `deletion_allowed` and deletes it; there is no pending window. This
 *   process forgets the keys it kept; another keeps serving its own until
 *   they expire, which is what `KEYS_CACHE_TTL_MS` bounds.
 * - **Refusals are answers**: a missing, soft-deleted or retired key, and a
 *   blob the key does not authenticate, are `KeyErased`; anything else,
 *   `403` and a missing mount included, is `KeysUnavailable`, never cached.
 * - **Every operation is reported to `Observers`** (`component: "keys"`); a
 *   key served from memory reports nothing.
 */
export const transitKeys = (
  options: TransitKeysOptions = {},
): Module<EnvelopeKeys, ConfigInvalid, TransitKeysEnv | Clock | TransitToken> => {
  const schema = Config.object({
    address: Config.url("KEYS_TRANSIT_ADDRESS"),
    timeoutMs: timeout(options.timeoutMs),
    mount: Config.pinned(
      options.mount,
      Config.string("KEYS_TRANSIT_MOUNT", { default: "transit" }),
    ),
    keyPrefix: Config.string("KEYS_TRANSIT_KEY_PREFIX"),
    cacheTtlMs: cacheTtl(options.cacheTtlMs),
  });
  return Module("TransitKeys")({
    needs: [Env, Clock, TransitToken],
    provides: [
      noObserverMember,
      Provider(TransitKeysConfig)({
        inject: { env: Config.env(schema) },
        make: ({ env }) =>
          Config.parse(
            TransitKeysConfig.portId,
            schema,
          )(env).flatMap(
            secured(TransitKeysConfig.portId, "transitKeys()", options.allowInsecureAddress),
          ),
      }),
      Provider(EnvelopeKeys)({
        inject: {
          config: TransitKeysConfig,
          tokens: TransitToken,
          observers: Observers,
          clock: Clock,
        },
        sync: ({ config, tokens, observers, clock }) =>
          envelopeKeys(transitKeyService(config, tokens), config.cacheTtlMs, observers, clock),
      }),
    ],
    exports: [EnvelopeKeys],
  });
};

/** What Transit says, with `400`, for a generation it will not unwrap, and the reason each sentence gives. */
const ERASED: readonly (readonly [RegExp, KeyErased["reason"]])[] = [
  [/^encryption key not found$/, "not_found"],
  [/soft-deleted key$/, "pending_deletion"],
  [/disallowed by policy \(too old\)$/, "disabled"],
  [/^cipher: message authentication failed$/, "refused"],
  [/^invalid ciphertext/, "refused"],
];

/** What Transit says, with `400`, for a key there is nothing left of to delete. */
const GONE = /^no existing key named .* could be found$|could not delete key; not found$/;

/** Transit's own rule for a key name, so an owner can never spell another path. */
const KEY_NAME = /^\w(?:[\w.-]*\w)?$/;

const transitKeyService = (
  config: ServiceOf<TransitKeysConfig>,
  tokens: TransitTokenService,
): KeyService => {
  const unavailable = (
    operation: KeysUnavailable["operation"],
    owner: string,
    cause: unknown,
  ): KeysUnavailable => new KeysUnavailable({ operation, owner, cause });

  const call = (
    operation: KeysUnavailable["operation"],
    owner: string,
    method: "GET" | "POST" | "DELETE",
    path: (key: string) => string,
    body?: unknown,
  ): AsyncResult<Answer, KeysUnavailable> => {
    const key = `${config.keyPrefix}${owner}`;
    return KEY_NAME.test(key)
      ? tokens
          .token(owner)
          .mapErrCases((matcher) =>
            matcher.with(P.tag("TransitTokenUnavailable"), (cause) =>
              unavailable(operation, owner, cause),
            ),
          )
          .flatMap((token) =>
            fromPromise(ask(config, method, `${config.mount}/${path(key)}`, token, body), (cause) =>
              unavailable(operation, owner, cause),
            ),
          )
      : ErrAsync(
          unavailable(operation, owner, new TypeError(`"${key}" is not a Transit key name`)),
        );
  };

  const refusal = (
    operation: KeysUnavailable["operation"],
    owner: string,
    keyId: string,
    answer: Answer,
  ): KeyErased | KeysUnavailable => {
    const cause = refused(answer);
    const reason =
      answer.status === 400
        ? ERASED.find(([sentence]) => cause.errors.some((error) => sentence.test(error)))?.[1]
        : undefined;
    return reason === undefined
      ? unavailable(operation, owner, cause)
      : new KeyErased({ owner, keyId, reason });
  };

  const contextOf = (owner: string, keyId: string): string =>
    Buffer.from(JSON.stringify([owner, keyId])).toString("base64");

  return {
    unwrap: ({ owner, keyId, wrapped }) =>
      call("unwrap", owner, "POST", (key) => `decrypt/${key}`, {
        ciphertext: new TextDecoder().decode(wrapped),
        context: contextOf(owner, keyId),
      }).flatMap((answer) =>
        answer.status === 200
          ? // Always set by `decrypt`; were it missing, decoding would throw, a defect.
            Ok(Uint8Array.fromBase64(field(field(answer.body, "data"), "plaintext") as string))
          : Err(refusal("unwrap", owner, keyId, answer)),
      ),

    wrap: (owner, keyId) =>
      call("provision", owner, "GET", (key) => `keys/${key}`)
        .flatMap((answer): Result<void, KeyErased | KeysUnavailable> =>
          // A missing key is left to `datakey`, which says so; a missing mount is `404` too.
          answer.status === 404
            ? Ok(undefined)
            : answer.status !== 200
              ? Err(refusal("provision", owner, keyId, answer))
              : field(field(answer.body, "data"), "derived") === true
                ? Ok(undefined)
                : Err(
                    unavailable(
                      "provision",
                      owner,
                      new TypeError("the owner's Transit key was not created with derived=true"),
                    ),
                  ),
        )
        .flatMap(() =>
          call("provision", owner, "POST", (key) => `datakey/wrapped/${key}`, {
            context: contextOf(owner, keyId),
            bits: 256,
          }),
        )
        .flatMap((answer) =>
          answer.status === 200
            ? Ok(
                new TextEncoder().encode(field(field(answer.body, "data"), "ciphertext") as string),
              )
            : Err(refusal("provision", owner, keyId, answer)),
        ),

    erase: (owner) =>
      call("erase", owner, "POST", (key) => `keys/${key}/config`, { deletion_allowed: true })
        .flatMap((allowed) =>
          allowed.status === 200
            ? call("erase", owner, "DELETE", (key) => `keys/${key}`)
            : OkAsync(allowed),
        )
        .flatMap((answer) => {
          const cause = refused(answer);
          return answer.status === 204 ||
            (answer.status === 400 && cause.errors.some((error) => GONE.test(error)))
            ? Ok<void>(undefined)
            : Err(unavailable("erase", owner, cause));
        }),
  };
};
