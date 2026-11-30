import { copyFile, readFile, writeFile } from "node:fs/promises";

import { ConfigInvalid } from "@btravstack/config";
import { OkAsync, P, allAsync, fromSafePromise } from "unthrown";
import { describe, expect } from "vitest";

import { envelopeKeysContract } from "./__tests__/contract.js";
import { KEY_PREFIX, transitIt as it } from "./__tests__/test-fixtures.js";
import { EnvelopeKeys, KeyErased, KeysUnavailable } from "./keys.js";
import { TransitTokenUnavailable, transitJwtLogin, transitTokenFile } from "./transit.js";

describe("transitKeys", () => {
  envelopeKeysContract(it, { erased: "not_found" });

  describe("a key that binds nothing", () => {
    it("should refuse to provision under a key that is not derived", async ({
      keys,
      env,
      owner,
    }) => {
      // GIVEN an owner whose key ignores the context it is handed
      const { owner: id } = await owner({ derived: false });

      // WHEN a generation is provisioned
      const provisioned = await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).provision(id, "k1"));

      // THEN it is a deployment mistake, and no unbound generation is made
      expect(provisioned).toBeErrWith(
        expect.objectContaining({
          constructor: KeysUnavailable,
          operation: "provision",
          owner: id,
          cause: expect.objectContaining({ message: expect.stringContaining("derived=true") }),
        }),
      );
    });

    it("should refuse to provision under a key it may not read", async ({
      keys,
      env,
      owner,
      tokenFile,
    }) => {
      // GIVEN an owner with a key, and a token that may make data keys but not read the key
      const { owner: id } = await owner();
      const blind = {
        ...env,
        KEYS_TRANSIT_TOKEN_FILE: await tokenFile(
          `path "transit/datakey/wrapped/${KEY_PREFIX}*" { capabilities = ["update"] }`,
        ),
      };

      // WHEN a generation is provisioned
      const provisioned = await keys({ env: blind }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(id, "k1"),
      );

      // THEN nothing is made under a key nobody checked
      expect(provisioned).toBeErrWith(
        expect.objectContaining({
          constructor: KeysUnavailable,
          operation: "provision",
          owner: id,
          cause: expect.objectContaining({ status: 403 }),
        }),
      );
    });
  });

  describe("a soft-deleted key", () => {
    it("should answer erased to an unwrap", async ({ keys, env, owner }) => {
      // GIVEN a generation whose owner's key is then soft-deleted
      const subject = await owner();

      // WHEN it is unwrapped
      const root = await keys({ env }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(subject.owner, "k1"),
      )
        .flatTap(() => fromSafePromise(subject.softDelete()))
        .flatMap((generation) => keys({ env }, (ctx) => ctx.get(EnvelopeKeys).rootKey(generation)));

      // THEN it is erased, while an operator can still restore the key
      expect(root).toBeErrWith(
        new KeyErased({ owner: subject.owner, keyId: "k1", reason: "pending_deletion" }),
      );
    });

    it("should answer erased to a provisioning", async ({ keys, env, owner }) => {
      // GIVEN an owner whose key is soft-deleted
      const subject = await owner();
      await subject.softDelete();

      // WHEN a generation is provisioned
      const provisioned = await keys({ env }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(subject.owner, "k1"),
      );

      // THEN no generation can be made under it
      expect(provisioned).toBeErrWith(
        new KeyErased({ owner: subject.owner, keyId: "k1", reason: "pending_deletion" }),
      );
    });
  });

  describe("a retired key version", () => {
    it("should answer erased to an unwrap", async ({ keys, env, owner }) => {
      // GIVEN a generation, then a rotation that stops the version that wrapped it decrypting
      const subject = await owner();

      // WHEN it is unwrapped
      const root = await keys({ env }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(subject.owner, "k1"),
      )
        .flatTap(() => fromSafePromise(subject.retire()))
        .flatMap((generation) => keys({ env }, (ctx) => ctx.get(EnvelopeKeys).rootKey(generation)));

      // THEN it is erased
      expect(root).toBeErrWith(
        new KeyErased({ owner: subject.owner, keyId: "k1", reason: "disabled" }),
      );
    });
  });

  describe("erase", () => {
    it("should delete the owner's key at once", async ({ keys, env, owner }) => {
      // GIVEN an owner with a key
      const subject = await owner();

      // WHEN it is erased
      const erased = await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).erase(subject.owner));

      // THEN the key is gone, with no window to cancel in
      expect(await erased.toAsync().flatMap(() => fromSafePromise(subject.exists()))).toBeOkWith(
        false,
      );
    });

    it("should answer unavailable, never done, to a token that may not delete", async ({
      keys,
      env,
      owner,
      tokenFile,
    }) => {
      // GIVEN an owner with a key, and a token that may only read keys
      const { owner: id } = await owner();
      const reading = {
        ...env,
        KEYS_TRANSIT_TOKEN_FILE: await tokenFile(
          `path "transit/keys/${KEY_PREFIX}*" { capabilities = ["read"] }`,
        ),
      };

      // WHEN the owner is erased
      const erased = await keys({ env: reading }, (ctx) => ctx.get(EnvelopeKeys).erase(id));

      // THEN the refusal is an outage, carrying what the service said
      expect(erased).toBeErrWith(
        expect.objectContaining({
          constructor: KeysUnavailable,
          operation: "erase",
          owner: id,
          cause: expect.objectContaining({ status: 403 }),
        }),
      );
    });
  });

  describe("the token", () => {
    it("should be asked for with the owner each request is about", async ({
      keys,
      env,
      owner,
      tokenFile,
    }) => {
      // GIVEN a token source that records who it was asked for
      const { owner: id } = await owner();
      const token = (await readFile(await tokenFile(), "utf8")).trim();
      const asked: string[] = [];
      const recording = {
        token: (about: string) => {
          asked.push(about);
          return OkAsync(token);
        },
      };

      // WHEN one owner's generation is provisioned and unwrapped, and another owner erased
      const done = await keys({ env, token: recording }, (ctx) => {
        const service = ctx.get(EnvelopeKeys);
        return service
          .provision(id, "k1")
          .flatMap((generation) => service.rootKey(generation))
          .flatMap(() => service.erase("nobody"));
      });

      // THEN every request asked for its own owner's token
      expect(done.map(() => asked)).toBeOkWith([id, id, id, "nobody"]);
    });

    it("should answer unavailable, never erased, when it covers another owner's key alone", async ({
      keys,
      env,
      owner,
      tokenFile,
    }) => {
      // GIVEN one owner's generation, and a token whose policy covers a second owner's key alone
      const first = await owner();
      const second = await owner();
      const scoped = {
        ...env,
        KEYS_TRANSIT_TOKEN_FILE: await tokenFile(
          `path "transit/decrypt/${KEY_PREFIX}${second.owner}" { capabilities = ["update"] }`,
        ),
      };

      // WHEN the first owner's generation is unwrapped with it
      const root = await keys({ env }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(first.owner, "k1"),
      ).flatMap((generation) =>
        keys({ env: scoped }, (ctx) => ctx.get(EnvelopeKeys).rootKey(generation)),
      );

      // THEN the permission refusal is an outage
      expect(root).toBeErrWith(
        expect.objectContaining({
          constructor: KeysUnavailable,
          operation: "unwrap",
          owner: first.owner,
          cause: expect.objectContaining({ status: 403, errors: [expect.any(String)] }),
        }),
      );
    });

    it("should answer unavailable when none can be obtained", async ({ keys, env }) => {
      // GIVEN a token file nothing wrote
      const tokenless = { ...env, KEYS_TRANSIT_TOKEN_FILE: "/nowhere/token" };

      // WHEN a generation is provisioned
      const provisioned = await keys({ env: tokenless }, (ctx) =>
        ctx.get(EnvelopeKeys).provision("o", "k1"),
      );

      // THEN it is an outage, carrying the token's own failure
      expect(provisioned).toBeErrWith(
        expect.objectContaining({
          constructor: KeysUnavailable,
          operation: "provision",
          owner: "o",
          cause: expect.any(TransitTokenUnavailable),
        }),
      );
    });
  });

  describe("requests", () => {
    it("should answer unavailable, never erased, when the engine is not mounted there", async ({
      keys,
      env,
      tokenFile,
    }) => {
      // GIVEN a mount nothing is at, and a token that may reach it
      const anywhere = {
        ...env,
        KEYS_TRANSIT_TOKEN_FILE: await tokenFile(
          `path "*" { capabilities = ["create", "read", "update", "delete"] }`,
        ),
      };

      // WHEN a generation is unwrapped
      const root = await keys({ env: anywhere, mount: "nowhere" }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .rootKey({ owner: "o", keyId: "k1", wrapped: new Uint8Array([1, 2, 3]) }),
      );

      // THEN the missing route is a deployment mistake
      expect(root).toBeErrWith(
        expect.objectContaining({
          constructor: KeysUnavailable,
          operation: "unwrap",
          cause: expect.objectContaining({ status: 404 }),
        }),
      );
    });

    it("should refuse an owner that would spell another path", async ({ keys, env }) => {
      // GIVEN an owner that is not a Transit key name
      const id = "o/../../sys/seal";

      // WHEN it is erased
      const erased = await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).erase(id));

      // THEN nothing is sent
      expect(erased).toBeErrWith(
        expect.objectContaining({
          constructor: KeysUnavailable,
          operation: "erase",
          owner: id,
          cause: expect.objectContaining({ message: expect.stringContaining("key name") }),
        }),
      );
    });

    it("should give up on a request after the timeout", async ({ keys, env, stub }) => {
      // GIVEN a server that never answers
      const silent = { ...env, KEYS_TRANSIT_ADDRESS: stub.silent };

      // WHEN a generation is unwrapped with a short timeout
      const root = await keys({ env: silent, timeoutMs: 50 }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .rootKey({ owner: "o", keyId: "k1", wrapped: new Uint8Array([1, 2, 3]) }),
      );

      // THEN it is an outage
      expect(root).toBeErrWith(
        expect.objectContaining({
          constructor: KeysUnavailable,
          operation: "unwrap",
          cause: expect.objectContaining({ name: "TimeoutError" }),
        }),
      );
    });

    it("should not follow a redirect with the token", async ({ keys, env, stub }) => {
      // GIVEN a server that answers a redirect
      const redirecting = { ...env, KEYS_TRANSIT_ADDRESS: stub.redirecting };

      // WHEN an owner is erased
      const erased = await keys({ env: redirecting }, (ctx) => ctx.get(EnvelopeKeys).erase("o"));

      // THEN it is an outage
      expect(erased).toBeErrWith(
        expect.objectContaining({ constructor: KeysUnavailable, operation: "erase", owner: "o" }),
      );
    });
  });

  describe("configuration", () => {
    it("should reach an address written with a trailing slash", async ({ keys, env, owner }) => {
      // GIVEN the server's address, ending in a slash
      const { owner: id } = await owner();
      const slashed = { ...env, KEYS_TRANSIT_ADDRESS: `${env["KEYS_TRANSIT_ADDRESS"]}/` };

      // WHEN a generation is provisioned
      const provisioned = await keys({ env: slashed }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(id, "k1"),
      );

      // THEN the request found its route
      expect(provisioned).toBeOk();
    });

    it("should refuse a cleartext address off loopback", async ({ keys, env }) => {
      // GIVEN an http: address on another host
      const cleartext = { ...env, KEYS_TRANSIT_ADDRESS: "http://openbao.internal:8200" };

      // WHEN the graph is built
      const built = await keys({ env: cleartext }, (ctx) => ctx.get(EnvelopeKeys).erase("o"));

      // THEN the variable is named, before any token is sent
      expect(built).toBeErrWith(
        expect.objectContaining({
          constructor: ConfigInvalid,
          message: expect.stringContaining("KEYS_TRANSIT_ADDRESS"),
        }),
      );
    });

    it("should accept a cleartext address the root allowed", async ({ keys, env }) => {
      // GIVEN the same address, and the opt-in pinned
      const cleartext = { ...env, KEYS_TRANSIT_ADDRESS: "http://openbao.internal:8200" };

      // WHEN the graph is built
      const built = await keys({ env: cleartext, allowInsecureAddress: true }, (ctx) =>
        OkAsync(Object.keys(ctx.get(EnvelopeKeys)).sort()),
      );

      // THEN it provides the port, without a request
      expect(built).toBeOkWith(["erase", "provision", "rootKey"]);
    });

    it("should refuse an address that is not a URL", async ({ keys, env }) => {
      // GIVEN an address that is not one
      const malformed = { ...env, KEYS_TRANSIT_ADDRESS: "localhost" };

      // WHEN the graph is built
      const built = await keys({ env: malformed }, (ctx) => ctx.get(EnvelopeKeys).erase("o"));

      // THEN the variable is named
      expect(built).toBeErrWith(
        expect.objectContaining({
          constructor: ConfigInvalid,
          message: expect.stringContaining("KEYS_TRANSIT_ADDRESS"),
        }),
      );
    });
  });
});

describe("transitTokenFile", () => {
  it("should answer what the file holds by then", async ({ tokens, tokenFile }) => {
    // GIVEN a token file, rewritten after it was first read
    const file = await tokenFile();
    const first = (await readFile(file, "utf8")).trim();

    // WHEN the token is asked before and after
    const answers = await tokens(transitTokenFile(), { KEYS_TRANSIT_TOKEN_FILE: file }, (source) =>
      source
        .token("o")
        .flatMap((before) =>
          fromSafePromise(writeFile(file, "rotated\n")).flatMap(() =>
            source.token("o").map((after) => [before, after]),
          ),
        ),
    );

    // THEN each request reads the file as it is
    expect(answers).toBeOkWith([first, "rotated"]);
  });

  it("should answer unavailable when the file cannot be read", async ({ tokens }) => {
    // GIVEN a file nothing wrote
    const env = { KEYS_TRANSIT_TOKEN_FILE: "/nowhere/token" };

    // WHEN the token is asked
    const token = await tokens(transitTokenFile(), env, (source) => source.token("o"));

    // THEN the read's failure is carried
    expect(token).toBeErrWith(
      expect.objectContaining({
        constructor: TransitTokenUnavailable,
        cause: expect.objectContaining({ code: "ENOENT" }),
      }),
    );
  });

  it("should refuse a graph that names no file", async ({ tokens }) => {
    // GIVEN an environment without the variable
    const env = {};

    // WHEN the graph is built
    const built = await tokens(transitTokenFile(), env, (source) => source.token("o"));

    // THEN the variable is named
    expect(built).toBeErrWith(
      expect.objectContaining({
        constructor: ConfigInvalid,
        message: expect.stringContaining("KEYS_TRANSIT_TOKEN_FILE"),
      }),
    );
  });
});

describe("transitJwtLogin", () => {
  it("should log in with the JWT for a token the engine accepts", async ({
    tokens,
    keys,
    env,
    owner,
    jwtAuth,
  }) => {
    // GIVEN an auth mount with a role, a JWT that role accepts, and an owner with a key
    const { mount, role, jwtFile } = await jwtAuth();
    const { owner: id } = await owner();
    const login = { ...env, KEYS_TRANSIT_LOGIN_ROLE: role };

    // WHEN the adapter provisions with the login as its token
    const provisioned = await tokens(transitJwtLogin({ mount, jwtFile }), login, (source) =>
      keys({ env, token: source }, (ctx) => ctx.get(EnvelopeKeys).provision(id, "k1")),
    );

    // THEN the login's token carried the role's policy
    expect(provisioned).toBeOkWith(expect.objectContaining({ owner: id, keyId: "k1" }));
  });

  it("should keep the token until a minute before its lease ends", async ({
    tokens,
    env,
    jwtAuth,
    clock,
  }) => {
    // GIVEN a login whose token is leased for ten minutes
    const { mount, role, jwtFile } = await jwtAuth();
    const login = {
      ...env,
      KEYS_TRANSIT_LOGIN_MOUNT: mount,
      KEYS_TRANSIT_LOGIN_ROLE: role,
      KEYS_TRANSIT_LOGIN_JWT_FILE: jwtFile,
    };

    // WHEN the token is asked again just short of nine minutes on
    const same = await tokens(transitJwtLogin(), login, (source) =>
      source.token("o").flatMap((first) =>
        clock
          .advance(539_999)
          .flatMap(() => source.token("o"))
          .map((second) => first === second),
      ),
    );

    // THEN the one login answered both
    expect(same).toBeOkWith(true);
  });

  it("should log in again a minute before the lease ends", async ({
    tokens,
    env,
    jwtAuth,
    clock,
  }) => {
    // GIVEN a login whose token is leased for ten minutes
    const { mount, role, jwtFile } = await jwtAuth();
    const login = {
      ...env,
      KEYS_TRANSIT_LOGIN_MOUNT: mount,
      KEYS_TRANSIT_LOGIN_ROLE: role,
      KEYS_TRANSIT_LOGIN_JWT_FILE: jwtFile,
    };

    // WHEN the token is asked again nine minutes on
    const same = await tokens(transitJwtLogin(), login, (source) =>
      source.token("o").flatMap((first) =>
        clock
          .advance(540_000)
          .flatMap(() => source.token("o"))
          .map((second) => first === second),
      ),
    );

    // THEN a second login answered a token of its own
    expect(same).toBeOkWith(false);
  });

  it("should share one login between concurrent callers", async ({ tokens, env, jwtAuth }) => {
    // GIVEN a login nobody has made yet
    const { mount, role, jwtFile } = await jwtAuth();
    const login = { ...env, KEYS_TRANSIT_LOGIN_ROLE: role };

    // WHEN two callers ask at once
    const same = await tokens(transitJwtLogin({ mount, jwtFile }), login, (source) =>
      allAsync([source.token("a"), source.token("b")]).map(([a, b]) => a === b),
    );

    // THEN both hold the one token a single login answered
    expect(same).toBeOkWith(true);
  });

  it("should answer unavailable for a role the mount does not have", async ({
    tokens,
    env,
    jwtAuth,
  }) => {
    // GIVEN a role nobody created
    const { mount, jwtFile } = await jwtAuth();
    const login = { ...env, KEYS_TRANSIT_LOGIN_ROLE: "nobody" };

    // WHEN the token is asked
    const token = await tokens(transitJwtLogin({ mount, jwtFile }), login, (source) =>
      source.token("o"),
    );

    // THEN the refusal is carried
    expect(token).toBeErrWith(
      expect.objectContaining({
        constructor: TransitTokenUnavailable,
        cause: expect.objectContaining({ status: 400, errors: [expect.any(String)] }),
      }),
    );
  });

  it("should ask again after a login that failed", async ({ tokens, env, jwtAuth }) => {
    // GIVEN a JWT file that is not there yet
    const { mount, role, jwtFile } = await jwtAuth();
    const later = `${jwtFile}.later`;
    const login = { ...env, KEYS_TRANSIT_LOGIN_ROLE: role };

    // WHEN the token is asked before the file is written, and again after
    const answers = await tokens(transitJwtLogin({ mount, jwtFile: later }), login, (source) =>
      source
        .token("o")
        .map((): string => "a token")
        .recoverErrCases((matcher) =>
          matcher.with(P.tag("TransitTokenUnavailable"), () => "unavailable"),
        )
        .flatMap((before) =>
          fromSafePromise(copyFile(jwtFile, later)).flatMap(() =>
            source.token("o").map((after) => [before, typeof after]),
          ),
        ),
    );

    // THEN the failure was not kept
    expect(answers).toBeOkWith(["unavailable", "string"]);
  });

  it("should read the pod's service-account token on the Kubernetes mount by default", async ({
    tokens,
    env,
  }) => {
    // GIVEN a process that is not a pod, and nothing but the role set
    const login = { ...env, KEYS_TRANSIT_LOGIN_ROLE: "keys" };

    // WHEN the token is asked
    const token = await tokens(transitJwtLogin(), login, (source) => source.token("o"));

    // THEN the projected token is what it looked for
    expect(token).toBeErrWith(
      expect.objectContaining({
        constructor: TransitTokenUnavailable,
        cause: expect.objectContaining({
          code: "ENOENT",
          path: "/var/run/secrets/kubernetes.io/serviceaccount/token",
        }),
      }),
    );
  });

  it("should refuse a cleartext address off loopback", async ({ tokens }) => {
    // GIVEN an http: address on another host
    const login = {
      KEYS_TRANSIT_ADDRESS: "http://openbao.internal:8200",
      KEYS_TRANSIT_LOGIN_ROLE: "keys",
    };

    // WHEN the graph is built
    const built = await tokens(transitJwtLogin(), login, (source) => source.token("o"));

    // THEN the variable is named, before any JWT is sent
    expect(built).toBeErrWith(
      expect.objectContaining({
        constructor: ConfigInvalid,
        message: expect.stringContaining("KEYS_TRANSIT_ADDRESS"),
      }),
    );
  });
});
