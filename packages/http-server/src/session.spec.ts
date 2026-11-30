import type { ConfigInvalid } from "@btravstack/config";
import { cookieHeader, it, sessionKeys } from "@btravstack/internal-http-fixtures";
import { createFakeClock } from "@btravstack/testing";
import { compactDecrypt, decodeProtectedHeader } from "jose";
import type { Result } from "unthrown";
import { describe, expect } from "vitest";

describe("sessionCodec", () => {
  it("seals a principal and unseals it back, on the default lifetime", async ({
    sessionCodecOf,
  }) => {
    // GIVEN a codec over one key, pinning no lifetime
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();

    // WHEN a principal is sealed and the cookie handed straight back
    const opened = codec
      .seal({
        principal: { userId: "u-1" },
        sid: "s-1",
        iss: "https://login.test/",
        clientId: "login-test",
      })
      .flatMap((cookie) => codec.unseal(cookie))
      .map((session) => ({ ...session, lifetime: (session?.exp ?? 0) - (session?.iat ?? 0) }));

    // THEN the session is what went in, and the twelve hours are the codec's
    // rather than the caller's
    await expect(opened).toBeOkWith(
      expect.objectContaining({
        principal: { userId: "u-1" },
        sid: "s-1",
        iss: "https://login.test/",
        clientId: "login-test",
        lifetime: 43_200,
      }),
    );
  });

  it("seals under dir and A256GCM, which is what it will open", async ({ sessionCodecOf }) => {
    // GIVEN a codec
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();

    // WHEN a session is sealed and its protected header read back
    const header = (await codec.seal({ principal: { userId: "u-1" } })).map(decodeProtectedHeader);

    // THEN it is direct encryption under AES-256-GCM: the key IS the content
    // key, and nothing weaker is expressible
    await expect(header).toBeOkWith({ alg: "dir", enc: "A256GCM" });
  });

  it("refuses a cookie its own key opens under another algorithm", async ({
    sessionCodecOf,
    forgeSession,
  }) => {
    // GIVEN a forged session under two algorithm pairs `jose` would otherwise
    // accept with this very key — the shape a sibling holder of the key mints
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const payload = { principal: { userId: "attacker" }, iat: 0, exp: 4_102_444_800 };
    const read = {
      weakEnc: (
        await forgeSession(
          sessionKeys.alpha,
          { alg: "dir", enc: "A128CBC-HS256" },
          payload,
        ).flatMap(codec.unseal)
      ).get(),
      wrappedKey: (
        await forgeSession(sessionKeys.alpha, { alg: "A256KW", enc: "A256GCM" }, payload).flatMap(
          codec.unseal,
        )
      ).get(),
    };

    // THEN neither opens: holding the key is not enough, because the codec
    // decrypts only what it issues
    expect(read).toEqual({ weakEnc: undefined, wrappedKey: undefined });
  });

  it("refuses a cookie sealed for another purpose under the very same algorithm", async ({
    sessionCodecOf,
    forgeSession,
  }) => {
    // GIVEN two payloads a sibling holder of these keys seals — an OIDC login's
    // transient is the one this repository is about to ship — each otherwise a
    // perfectly good session, and each replayed under the session cookie's
    // name, which a client is free to do: `__Host-` binds `Set-Cookie`, never a
    // request
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const forged = (payload: unknown) =>
      forgeSession(sessionKeys.alpha, { alg: "dir", enc: "A256GCM" }, payload).flatMap(
        codec.unseal,
      );
    const session = { principal: { userId: "u-1" }, iat: 0, exp: 4_102_444_800 };
    const read = {
      noTyp: (await forged(session)).get(),
      otherTyp: (await forged({ ...session, typ: "oidc" })).get(),
    };

    // THEN neither opens: the algorithm pin refuses another ALGORITHM under our
    // key, and only `typ` refuses another PURPOSE under our algorithm
    expect(read).toEqual({ noTyp: undefined, otherTyp: undefined });
  });

  it("answers a defect on the channel when a principal cannot be serialised", async ({
    sessionCodecOf,
  }) => {
    // GIVEN a principal the application built with a cycle in it — `principal`
    // is `unknown`, so nothing stopped it arriving here
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const cyclic: Record<string, unknown> = {};
    cyclic["self"] = cyclic;

    // WHEN it is sealed. The call itself must return, which is the assertion's
    // other half: a throw here would never reach `expect`
    const sealed = codec.seal({ principal: cyclic });

    // THEN the failure arrives on the channel the signature promised, because
    // the serialisation runs inside the guard rather than before it
    await expect(sealed).toBeDefectWith(expect.objectContaining({ constructor: TypeError }));
  });

  it("refuses a cookie its own key opens whose payload is not a session", async ({
    sessionCodecOf,
    forgeSession,
  }) => {
    // GIVEN sessions forged under the codec's own header and key, carrying the
    // payloads a real seal never writes
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const forged = (payload: unknown) =>
      forgeSession(sessionKeys.alpha, { alg: "dir", enc: "A256GCM" }, payload).flatMap(
        codec.unseal,
      );
    const read = {
      nothing: (await forged(null)).get(),
      stringExp: (await forged({ typ: "session", principal: {}, iat: 0, exp: "9999999999" })).get(),
      noPrincipal: (await forged({ typ: "session", iat: 0, exp: 4_102_444_800 })).get(),
      stringScopes: (
        await forged({ typ: "session", principal: {}, iat: 0, exp: 4_102_444_800, scopes: "admin" })
      ).get(),
      numberScopes: (
        await forged({ typ: "session", principal: {}, iat: 0, exp: 4_102_444_800, scopes: [1] })
      ).get(),
      numberSid: (
        await forged({ typ: "session", principal: {}, iat: 0, exp: 4_102_444_800, sid: 123 })
      ).get(),
      numberIss: (
        await forged({ typ: "session", principal: {}, iat: 0, exp: 4_102_444_800, iss: 1 })
      ).get(),
      numberClientId: (
        await forged({ typ: "session", principal: {}, iat: 0, exp: 4_102_444_800, clientId: 1 })
      ).get(),
    };

    // THEN all eight are anonymous rather than a defect or a session that
    // coerced its way past the lifetime: the plaintext is authenticated, not
    // validated, so its shape is checked before it is trusted — and an ARRAY is
    // not enough for `scopes`, since a scheme intersects its own vocabulary
    // with whatever is inside it, nor a present `sid` for a `string`, which is
    // what `Session` declares and what a `principal` callback is handed
    expect(read).toEqual({
      nothing: undefined,
      stringExp: undefined,
      noPrincipal: undefined,
      stringScopes: undefined,
      numberScopes: undefined,
      numberSid: undefined,
      numberIss: undefined,
      numberClientId: undefined,
    });
  });

  it("answers undefined for a cookie sealed with a key that is gone", async ({
    sessionCodecOf,
  }) => {
    // GIVEN two codecs whose key lists have nothing in common — the deploy that
    // dropped the old key
    const sealer = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const reader = (await sessionCodecOf({ keys: [sessionKeys.beta] })).getOrThrow();

    // WHEN the second is handed a cookie the first sealed
    const opened = sealer.seal({ principal: { userId: "u-1" } }).flatMap(reader.unseal);

    // THEN the caller is anonymous rather than an error: a cookie nobody can
    // open is not a failed request
    await expect(opened).toBeOkWith(undefined);
  });

  it("unseals a cookie sealed by an older key still in the list", async ({ sessionCodecOf }) => {
    // GIVEN the middle of a rotation: a new key prepended, the old one kept
    const sealer = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const reader = (
      await sessionCodecOf({ keys: [sessionKeys.beta, sessionKeys.alpha] })
    ).getOrThrow();

    // WHEN a cookie sealed before the rotation arrives
    const opened = sealer.seal({ principal: { userId: "u-1" } }).flatMap(reader.unseal);

    // THEN it still opens — which is what makes rotation append, promote, drop
    await expect(opened).toBeOkWith(expect.objectContaining({ principal: { userId: "u-1" } }));
  });

  it("stamps iat and exp in whole seconds of the injected clock", async ({ sessionCodecOf }) => {
    // GIVEN a codec over a fake clock part-way through a second, on a one-minute lifetime
    const clock = createFakeClock(Temporal.Instant.fromEpochMilliseconds(1_700_000_000_900));
    const codec = (
      await sessionCodecOf({ keys: [sessionKeys.alpha], ttlSec: 60 }, clock)
    ).getOrThrow();

    // WHEN a session is sealed and its plaintext read back
    const cookie = (await codec.seal({ principal: { userId: "u-1" } })).get();
    const { plaintext } = await compactDecrypt(cookie, Buffer.from(sessionKeys.alpha, "base64url"));

    // THEN both are the clock's seconds, floored, and exp is iat plus the lifetime
    expect(JSON.parse(new TextDecoder().decode(plaintext))).toEqual(
      expect.objectContaining({ iat: 1_700_000_000, exp: 1_700_000_060 }),
    );
  });

  it("answers undefined once the injected clock reaches the session's exp", async ({
    sessionCodecOf,
  }) => {
    // GIVEN a session sealed on a one-minute lifetime under a fake clock
    const clock = createFakeClock(Temporal.Instant.fromEpochMilliseconds(1_700_000_000_900));
    const codec = (
      await sessionCodecOf({ keys: [sessionKeys.alpha], ttlSec: 60 }, clock)
    ).getOrThrow();
    const cookie = (await codec.seal({ principal: { userId: "u-1" } })).get();

    // WHEN the clock moves a minute on and the cookie is read back
    await clock.advance(60_000);
    const opened = codec.unseal(cookie);

    // THEN it is anonymous: the fake clock, not the wall clock, ended it
    await expect(opened).toBeOkWith(undefined);
  });

  it("answers undefined for a cookie past its lifetime", async ({ sessionCodecOf }) => {
    // GIVEN a codec whose sessions end the instant they are minted
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha], ttlSec: 0 })).getOrThrow();

    // WHEN one is sealed and read back
    const opened = codec.seal({ principal: { userId: "u-1" } }).flatMap(codec.unseal);

    // THEN it is anonymous: the lifetime is fixed, and an expired cookie is
    // simply not a session
    await expect(opened).toBeOkWith(undefined);
  });

  it("answers undefined for anything that is not a cookie it sealed", async ({
    sessionCodecOf,
  }) => {
    // GIVEN a codec
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();

    // WHEN it is handed no cookie at all, a string that is not a JWE, and a JWE
    // whose ciphertext was edited
    const sealed = (await codec.seal({ principal: { userId: "u-1" } })).get();
    const read = {
      absent: (await codec.unseal(undefined)).get(),
      nonsense: (await codec.unseal("nonsense")).get(),
      tampered: (await codec.unseal(`${sealed.slice(0, -4)}AAAA`)).get(),
    };

    // THEN all three are the same anonymous answer, so nothing outside learns
    // which of them it got wrong
    expect(read).toEqual({ absent: undefined, nonsense: undefined, tampered: undefined });
  });

  it("seals login state and unseals it back, on its own five-minute lifetime", async ({
    sessionCodecOf,
  }) => {
    // GIVEN a codec and the state a login flow carries across the provider
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const state = { verifier: "v-1", state: "s-1", nonce: "n-1", returnTo: "/orders" };

    // WHEN it is sealed, read back, and the cookie also opened by hand for what
    // the codec stamped on it
    const cookie = (await codec.transient.seal(state)).get();
    const { plaintext } = await compactDecrypt(
      cookie,
      new Uint8Array(Buffer.from(sessionKeys.alpha, "base64url")),
    );
    const stamped = JSON.parse(new TextDecoder().decode(plaintext)) as {
      readonly iat: number;
      readonly exp: number;
    };

    // THEN the state is what went in, carrying none of the markers the codec
    // stamped — and the five minutes are the codec's rather than a caller's
    expect({
      read: (await codec.transient.unseal(cookie)).get(),
      lifetime: stamped.exp - stamped.iat,
    }).toEqual({ read: state, lifetime: 300 });
  });

  it("refuses login state presented as a session", async ({ sessionCodecOf }) => {
    // GIVEN a transient whose state is a perfectly good session but for its
    // marker — `principal`, a string, and the codec's own numeric stamps
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();

    // WHEN the cookie is replayed under the session's name, which a client is
    // free to do: `__Host-` binds `Set-Cookie`, never a request
    const opened = codec.transient.seal({ principal: "u-1" }).flatMap(codec.unseal);

    // THEN it is anonymous: nothing but the marker separates two purposes
    // sharing one key list and one algorithm
    await expect(opened).toBeOkWith(undefined);
  });

  it("refuses a session presented as login state", async ({ sessionCodecOf }) => {
    // GIVEN a session whose principal is a string, so its payload is a
    // perfectly good record of flow state but for its marker
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();

    // WHEN it arrives where the login flow's own cookie is read
    const opened = codec.seal({ principal: "u-1" }).flatMap(codec.transient.unseal);

    // THEN it is nothing either: the two markers refuse each other in both
    // directions, by construction
    await expect(opened).toBeOkWith(undefined);
  });

  it("stamps its own markers over state that spells them", async ({ sessionCodecOf }) => {
    // GIVEN login state a caller did not fully author — task 3 builds one from
    // the request — spelling all three names the codec stamps, with a session's
    // own payload inside it
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const smuggled = { typ: "session", principal: "u-1", exp: "4102444800" };

    // WHEN it is sealed, then read back as BOTH a session and login state
    const cookie = (await codec.transient.seal(smuggled)).get();

    // THEN the markers the codec wrote won: the cookie is not a session, and
    // the state comes back without the caller's `typ` or `exp` — `seal` writes
    // those three names last, so nothing it is handed decides what the payload
    // is or how long it lives
    expect({
      asSession: (await codec.unseal(cookie)).get(),
      asState: (await codec.transient.unseal(cookie)).get(),
    }).toEqual({ asSession: undefined, asState: { principal: "u-1" } });
  });

  it("answers undefined for login state past its lifetime", async ({
    sessionCodecOf,
    forgeSession,
  }) => {
    // GIVEN a transient forged under the codec's own header and key, stamped
    // with a lifetime that ended in 1970 — the flow abandoned at the provider
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();

    // WHEN it comes back
    const opened = forgeSession(
      sessionKeys.alpha,
      { alg: "dir", enc: "A256GCM" },
      {
        typ: "oidc",
        verifier: "v-1",
        iat: 0,
        exp: 1,
      },
    ).flatMap(codec.transient.unseal);

    // THEN it is nothing: five minutes is the whole flow, and an expired
    // transient is simply not one
    await expect(opened).toBeOkWith(undefined);
  });

  it("refuses login state whose stamps are not numbers or whose values are not strings", async ({
    sessionCodecOf,
    forgeSession,
  }) => {
    // GIVEN transients forged under the codec's own header and key, carrying
    // the payloads a real `transient.seal` never writes
    const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
    const forged = (payload: unknown) =>
      forgeSession(sessionKeys.alpha, { alg: "dir", enc: "A256GCM" }, payload).flatMap(
        codec.transient.unseal,
      );
    const read = {
      nothing: (await forged(null)).get(),
      numberValue: (await forged({ typ: "oidc", verifier: 1, iat: 0, exp: 4_102_444_800 })).get(),
      nestedValue: (
        await forged({ typ: "oidc", verifier: { v: "x" }, iat: 0, exp: 4_102_444_800 })
      ).get(),
      stringExp: (await forged({ typ: "oidc", verifier: "v-1", iat: 0, exp: "4102444800" })).get(),
      stringIat: (
        await forged({ typ: "oidc", verifier: "v-1", iat: "0", exp: 4_102_444_800 })
      ).get(),
    };

    // THEN all five are nothing rather than a defect or a transient that
    // coerced its way past the lifetime: the plaintext is authenticated, not
    // validated, and flow state is strings all the way down
    expect(read).toEqual({
      nothing: undefined,
      numberValue: undefined,
      nestedValue: undefined,
      stringExp: undefined,
      stringIat: undefined,
    });
  });

  it("names HTTP_SESSION_KEYS when a key is not base64url of 32 bytes", async ({
    sessionCodecOf,
  }) => {
    // GIVEN three bad key lists: one where nothing decodes, one where a good key
    // sits beside a short one, and one carrying a stray character that decodes
    // to 32 bytes anyway — the typo a length check waves through
    const messageOf = (built: Result<unknown, ConfigInvalid>): string =>
      built.isErr() ? built.error.message : "WRONGLY ACCEPTED";
    const typo = `${sessionKeys.alpha.slice(0, 20)}!${sessionKeys.alpha.slice(20)}`;

    // WHEN each is bound
    const built = {
      allBad: messageOf(await sessionCodecOf({ keys: ["short"] })),
      oneBad: messageOf(await sessionCodecOf({ keys: [sessionKeys.alpha, "short"] })),
      typo: messageOf(await sessionCodecOf({ keys: [typo] })),
    };

    // THEN each is a configuration error at boot — never a failure at the first
    // request — naming the variable and WHICH key of the list it refused, so an
    // operator holding three secrets knows which to re-mint, without the value
    // reaching a log
    const named = (position: string, of: number): string =>
      `HttpSession could not be configured:\n  HTTP_SESSION_KEYS: key ${position} of ${of} is not 32 base64url bytes (A-Z a-z 0-9 - _, no padding) — mint one with \`node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))'\``;
    expect(built).toEqual({
      allBad: named("1", 1),
      oneBad: named("2", 2),
      typo: named("1", 1),
    });
  });
});

describe("sessionAuthenticator", () => {
  it("refuses a session another login minted", async ({ session }) => {
    // GIVEN a session sealed under another issuer, with the same keys
    // WHEN the browser presents it to this scheme
    const resolved = session
      .sealBare({
        principal: { userId: "u-1" },
        iss: "https://customers.test/",
        clientId: "login-test",
      })
      .flatMap((sealed) =>
        session.resolve(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
      );

    // THEN it is refused: a second login's session is never read as this one's
    await expect(resolved).toBeErrTagged("Unauthenticated");
  });

  it("refuses a session another client of the same issuer minted", async ({ session }) => {
    // GIVEN a session sealed by a second client registered with the same provider
    // WHEN the browser presents it to this scheme
    const resolved = session
      .sealBare({
        principal: { userId: "u-1" },
        iss: "https://login.test/",
        clientId: "customer-app",
      })
      .flatMap((sealed) =>
        session.resolve(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
      );

    // THEN it is refused: a login is its issuer AND its client, not the issuer alone
    await expect(resolved).toBeErrTagged("Unauthenticated");
  });

  it("refuses a session sealed with no issuer", async ({ session }) => {
    // GIVEN a session no login minted, sealed with the same keys
    // WHEN the browser presents it to this scheme
    const resolved = session
      .sealBare({ principal: { userId: "u-1" } })
      .flatMap((sealed) =>
        session.resolve(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
      );

    // THEN it is refused, since nothing says which login it belongs to
    await expect(resolved).toBeErrTagged("Unauthenticated");
  });

  it("reads its login from the variables that login reads, under its prefix", async ({
    session,
  }) => {
    // GIVEN a scheme paired with the staff login, and a session that login sealed
    const resolved = session.fromEnv("HTTP_OIDC_STAFF", {
      HTTP_OIDC_ISSUER: "https://customers.test/",
      HTTP_OIDC_CLIENT_ID: "customer-app",
      HTTP_OIDC_STAFF_ISSUER: "https://staff.test/",
      HTTP_OIDC_STAFF_CLIENT_ID: "staff-app",
    });

    // WHEN the staff login's session is presented
    const answered = resolved.flatMap((resolve) =>
      session
        .sealBare({
          principal: { userId: "u-1" },
          iss: "https://staff.test/",
          clientId: "staff-app",
        })
        .flatMap((sealed) =>
          resolve(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
        ),
    );

    // THEN it is accepted under HTTP_OIDC_STAFF_*, not HTTP_OIDC_*
    await expect(answered).toBeOkWith({ userId: "u-1" });
  });

  it("names its issuer variable at startup when it is unset", async ({ session }) => {
    // GIVEN a default scheme and an environment naming the client but no HTTP_OIDC_ISSUER
    // WHEN it is built
    const built = session.fromEnv(undefined, { HTTP_OIDC_CLIENT_ID: "login-test" });

    // THEN the ConfigInvalid names the variable the default login reads too
    await expect(built).toBeErrWith(
      expect.objectContaining({
        issues: [{ message: "is required", path: ["HTTP_OIDC_ISSUER"] }],
      }),
    );
  });

  it("resolves the principal a sealed cookie carries", async ({ session }) => {
    // GIVEN a session sealed by the codec the scheme reads with
    // WHEN the browser sends it back under the default cookie name
    const resolved = session
      .seal({ principal: { userId: "u-1" } })
      .flatMap((sealed) =>
        session.resolve(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
      );

    // THEN the identity arrives BARE — a scheme with no vocabulary answers what
    // the application put in, with nothing wrapped around it
    await expect(resolved).toBeOkWith({ userId: "u-1" });
  });

  it("reads its own cookie past a lookalike name and a valueless one", async ({ session }) => {
    // GIVEN a header carrying three cookies: one whose name merely STARTS with
    // the scheme's, one with no value at all, and the session itself last
    const resolved = session
      .seal({ principal: { userId: "u-1" } })
      // WHEN the browser sends all three back in one header
      .flatMap((sealed) =>
        session.resolve(
          cookieHeader("__Host-session-theme=dark", "consented", `__Host-session=${sealed}`),
          new URLSearchParams(),
        ),
      );

    // THEN the name is matched exactly and the rest is skipped rather than
    // taken for the session — a prefix match would have unsealed "dark"
    await expect(resolved).toBeOkWith({ userId: "u-1" });
  });

  it("takes the first cookie when the header repeats the name", async ({ session }) => {
    // GIVEN two sessions under one name, which is what a cookie set on a wider
    // path looks like by the time it reaches here
    const resolved = session.seal({ principal: { userId: "first" } }).flatMap((first) =>
      session
        .seal({ principal: { userId: "second" } })
        // WHEN both arrive under the same name
        .flatMap((second) =>
          session.resolve(
            cookieHeader(`__Host-session=${first}`, `__Host-session=${second}`),
            new URLSearchParams(),
          ),
        ),
    );

    // THEN the first wins — the order a browser sends them in is most specific
    // first, so a later duplicate cannot shadow the session
    await expect(resolved).toBeOkWith({ userId: "first" });
  });

  it("refuses a request with no cookie", async ({ session }) => {
    // GIVEN a request carrying no `cookie` header at all
    // WHEN it is resolved
    const resolved = await session.resolve({}, new URLSearchParams());

    // THEN it is refused, carrying no reason: the starter answers 401
    expect(resolved).toBeErrTagged("Unauthenticated");
  });

  it("refuses a request whose cookies do not include this one", async ({ session }) => {
    // GIVEN a header carrying other cookies only — a browser that never logged
    // in still sends the ones it has
    // WHEN it is resolved
    const resolved = await session.resolve(
      cookieHeader("theme=dark", "consented=1"),
      new URLSearchParams(),
    );

    // THEN it takes the same path as no header at all
    expect(resolved).toBeErrTagged("Unauthenticated");
  });

  it("refuses a cookie the codec cannot open", async ({ session }) => {
    // GIVEN a cookie under the right name whose value is not a JWE this codec
    // sealed
    // WHEN it is resolved
    const resolved = await session.resolve(
      cookieHeader("__Host-session=nonsense"),
      new URLSearchParams(),
    );

    // THEN it is `Unauthenticated`, indistinguishable from no cookie at all:
    // the codec answers one `undefined` for every way of failing to open
    expect(resolved).toBeErrTagged("Unauthenticated");
  });

  it("grants the intersection of its vocabulary and the session's scopes", async ({ session }) => {
    // GIVEN a session carrying one scope the scheme knows and one it does not
    const resolved = session
      .seal({ principal: { userId: "u-1" }, scopes: ["orders:export", "orders:destroy"] })
      // WHEN the scoped scheme reads it back
      .flatMap((sealed) =>
        session.scoped(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
      );

    // THEN the grant is the intersection: a session naming a scope this scheme
    // cannot grant gets nothing extra for it
    await expect(resolved).toBeOkWith(
      expect.objectContaining({ identity: { userId: "u-1" }, scopes: ["orders:export"] }),
    );
  });

  it("answers an empty grant for a session holding no scopes", async ({ session }) => {
    // GIVEN the same scoped scheme and a session that records nothing
    const resolved = session
      .seal({ principal: { userId: "u-1" } })
      // WHEN the scoped scheme reads it back
      .flatMap((sealed) =>
        session.scoped(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
      );

    // THEN the answer is still the SCOPED shape — decided once at composition,
    // so a route requiring a scope refuses this caller rather than reading an
    // identity that arrived bare
    await expect(resolved).toBeOkWith(
      expect.objectContaining({ identity: { userId: "u-1" }, scopes: [] }),
    );
  });

  it("refuses a session whose principal the application declines", async ({ session }) => {
    // GIVEN a scheme that trusts only a session an OIDC login minted, and a
    // session carrying no `sid`
    const resolved = session
      .seal({ principal: { userId: "u-1" } })
      // WHEN that scheme reads it back
      .flatMap((sealed) =>
        session.sid(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
      );

    // THEN it is refused: `principal` answering `undefined` is a REFUSAL, never
    // a principal of `undefined` handed to a handler
    await expect(resolved).toBeErrTagged("Unauthenticated");
  });

  it("refuses a session sealed with no principal at all", async ({ session }) => {
    // GIVEN a cookie the codec opens happily — it cannot know the application's
    // `P`, so a `null` principal seals and unseals
    const resolved = session
      .seal({ principal: null })
      // WHEN the default scheme reads it back
      .flatMap((sealed) =>
        session.resolve(cookieHeader(`__Host-session=${sealed}`), new URLSearchParams()),
      );

    // THEN the default `principal` refuses it, which is where that check
    // belongs: a handler is never handed `null` as its caller
    await expect(resolved).toBeErrTagged("Unauthenticated");
  });
});
