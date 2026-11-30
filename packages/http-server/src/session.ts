import {
  Config,
  ConfigInvalid,
  Env,
  type EnvReading,
  type MaybePinned,
  type OptionsAs,
  type Unpinned,
} from "@btravstack/config";
import { Clock, type ClockService } from "@btravstack/core";
import { Port, Provider, type AnyPort, type PortClassOf } from "@btravstack/di";
import { CompactEncrypt, compactDecrypt } from "jose";
import { ErrAsync, OkAsync, fromSafePromise, type AsyncResult } from "unthrown";

import {
  AuthenticatorUnavailable,
  HttpAuthenticator,
  Unauthenticated,
  grantOf,
  type Authenticator,
} from "./auth.js";
import { cookieValue } from "./cookie.js";
import type { OidcTokensService } from "./oidc-token-store.js";
import type { PrefixOf, ScopesOf } from "./options.js";

export { CookieSchemes, cookieScheme } from "./cookie.js";

/**
 * What the cookie carries: the application's own principal, and when the
 * session ends.
 *
 * The sealed payload also holds a `typ` marker this type does not declare —
 * `seal` writes it and `unseal` requires it, so nothing outside this module
 * sets or reads one. A session put back on the wire whole would carry it;
 * send the principal, not the session.
 */
export type Session<P> = {
  readonly principal: P;
  /** Opaque server-side credential reference, never an access or refresh token. */
  readonly tokenRef?: string;
  /**
   * The provider's session id, kept for logout; absent when the session was not
   * minted by an OIDC login.
   */
  readonly sid?: string;
  /**
   * What the login recorded the session as holding. A scheme grants the
   * INTERSECTION of its own vocabulary with this, so a session naming a scope
   * the scheme does not know grants nothing extra.
   */
  readonly scopes?: readonly string[];
  /**
   * The issuer of the login that minted the session, as that login is
   * configured. With {@link Session.clientId} it names the login:
   * `sessionAuthenticator` refuses a session from any other, so a second
   * login's session is never read as the first's.
   */
  readonly iss?: string;
  /** The client id of the login that minted the session — two logins may share an issuer. */
  readonly clientId?: string;
  readonly iat: number;
  readonly exp: number;
};

export type SessionCodecService = {
  /**
   * What {@link SessionCodecService.seal | seal} stamps, in seconds — the whole
   * session, since there is no sliding re-seal. It is published because a login
   * has to write the same number into the cookie's `Max-Age`: a browser holding
   * the cookie longer than the payload lives is a caller who looks anonymous
   * with a cookie still attached, and one holding it for less is a session cut
   * short by the wrapper rather than by the policy.
   */
  readonly ttlSec: number;
  /**
   * Seals a session into a JWE. `iat` and `exp` are stamped here rather than
   * accepted, so a caller cannot mint a session that outlives the policy.
   */
  readonly seal: (session: Omit<Session<unknown>, "iat" | "exp">) => AsyncResult<string, never>;
  /**
   * The cookie's value, opened with whichever key still holds it. Every failure
   * — no cookie, not a JWE, a key that is gone, a tampered ciphertext, a session
   * past its `exp` — is the same `undefined`: an anonymous caller, never an
   * error and never a hint about which of those it was.
   */
  readonly unseal: (cookie: string | undefined) => AsyncResult<Session<unknown> | undefined, never>;
  /**
   * The login flow's own state — a PKCE verifier, `state`, `nonce`, where to
   * return to — sealed with the SAME keys under its own purpose marker and a
   * five-minute lifetime. A transient read as a session, or a session read as
   * one, is `undefined`: the marker is what separates them.
   *
   * `typ`, `iat` and `exp` are the CODEC's: `seal` writes them over whatever
   * the state carries and `unseal` strips them off again, so a caller's own
   * value under one of those three names never survives the round trip — which
   * is what stops state built from a request deciding what the payload is.
   */
  readonly transient: {
    readonly seal: (state: Readonly<Record<string, string>>) => AsyncResult<string, never>;
    readonly unseal: (
      cookie: string | undefined,
    ) => AsyncResult<Readonly<Record<string, string>> | undefined, never>;
  };
};

export class SessionCodec extends Port("HttpSessionCodec")<SessionCodecService> {}

/** Twelve hours, fixed: there is no sliding re-seal, so this is the whole session. */
export const DEFAULT_TTL_SEC = 43_200;

/** Five minutes, and not an option: a login that takes longer is a login to start again. */
export const TRANSIENT_TTL_SEC = 300;

const KEY_BYTES = 32;

const HEADER = { alg: "dir", enc: "A256GCM" } as const;

// What this payload IS, written into the plaintext and required back. The
// algorithm pin refuses another algorithm under our key; this refuses another
// PURPOSE under our algorithm — the transient an OIDC login seals with these
// very keys, which a client is free to replay under the session cookie's name.
const TYP = "session";

// The login flow's own marker, on the same keys and the same algorithm.
const TRANSIENT_TYP = "oidc";

// What `seal` stamps, and what a transient's state is read WITHOUT.
const STAMPED = new Set(["typ", "iat", "exp"]);

// Decrypt only what this codec issues. Derived from `HEADER` so the two
// directions cannot drift apart.
const ALGORITHMS = {
  keyManagementAlgorithms: [HEADER.alg],
  contentEncryptionAlgorithms: [HEADER.enc],
};

// `Buffer.from` drops what base64url cannot spell rather than refusing it, so a
// typo that still decodes to 32 bytes is 32 DIFFERENT bytes — a boot that stays
// green and logs every session out. Re-encoding is what catches that, and the
// alphabet, and the padding.
const decodeKey = (value: string): Uint8Array | undefined => {
  const bytes = Buffer.from(value, "base64url");
  return bytes.length === KEY_BYTES && bytes.toString("base64url") === value
    ? new Uint8Array(bytes)
    : undefined;
};

const scopesOf = (value: unknown): boolean =>
  Array.isArray(value) && value.every((scope) => typeof scope === "string");

// What `seal` stamps, checked before anything else is trusted: the PURPOSE,
// and a numeric lifetime still running. The plaintext is authenticated, not
// validated — a key this codec holds could have sealed anything — so a `null`
// one used to defect on `.exp`, and a string `exp` used to coerce its way past
// the lifetime.
const stamped = (
  decoded: unknown,
  typ: string,
  now: number,
): (Record<string, unknown> & { readonly exp: number }) | undefined =>
  typeof decoded === "object" &&
  decoded !== null &&
  "typ" in decoded &&
  decoded.typ === typ &&
  "iat" in decoded &&
  typeof decoded.iat === "number" &&
  "exp" in decoded &&
  typeof decoded.exp === "number" &&
  decoded.exp > now
    ? (decoded as Record<string, unknown> & { readonly exp: number })
    : undefined;

// A session's own shape, past the stamp: a principal, and a string `scopes`
// would defect on the `Set` a scheme builds from it.
const sessionOf = (decoded: unknown, now: number): Session<unknown> | undefined => {
  const session = stamped(decoded, TYP, now);
  return session !== undefined &&
    "principal" in session &&
    (!("tokenRef" in session) ||
      (typeof session["tokenRef"] === "string" && session["tokenRef"].length > 0)) &&
    (!("sid" in session) || typeof session["sid"] === "string") &&
    (!("scopes" in session) || scopesOf(session["scopes"])) &&
    (!("iss" in session) || typeof session["iss"] === "string") &&
    (!("clientId" in session) || typeof session["clientId"] === "string")
    ? (session as unknown as Session<unknown>)
    : undefined;
};

// The transient's own shape, past the stamp: every other property a string —
// it is flow state, not a principal.
const transientOf = (
  decoded: unknown,
  now: number,
): Readonly<Record<string, string>> | undefined => {
  const transient = stamped(decoded, TRANSIENT_TYP, now);
  if (transient === undefined) return undefined;
  const state = Object.entries(transient).filter(([key]) => !STAMPED.has(key));
  return state.every(([, value]) => typeof value === "string")
    ? (Object.fromEntries(state) as Readonly<Record<string, string>>)
    : undefined;
};

// JWT `NumericDate`: whole seconds since the epoch, floored.
const secondsOf = (clock: ClockService): number => Math.floor(clock.now().epochMilliseconds / 1000);

// One decrypt loop for both purposes: every key is tried, the guard says what a
// plaintext IS and whether it is still live, and every failure is `undefined`.
const open = <T>(
  keys: readonly Uint8Array[],
  clock: ClockService,
  cookie: string | undefined,
  live: (decoded: unknown, now: number) => T | undefined,
): AsyncResult<T | undefined, never> =>
  cookie === undefined
    ? OkAsync(undefined)
    : fromSafePromise(
        (async () => {
          const now = secondsOf(clock);
          for (const key of keys) {
            const value = await compactDecrypt(cookie, key, ALGORITHMS)
              .then(({ plaintext }) => live(JSON.parse(new TextDecoder().decode(plaintext)), now))
              .catch(() => undefined);
            if (value !== undefined) return value;
          }
          return undefined;
        })(),
      );

// Serialised INSIDE the guard: a payload carries the application's own values,
// so a cycle in one is a Defect on the channel rather than a throw at a call
// site whose type says it cannot.
const sealed = (
  key: Uint8Array,
  clock: ClockService,
  ttlSec: number,
  body: (iat: number, exp: number) => object,
): AsyncResult<string, never> =>
  fromSafePromise(
    (async () => {
      const iat = secondsOf(clock);
      const payload = JSON.stringify(body(iat, iat + ttlSec));
      return await new CompactEncrypt(new TextEncoder().encode(payload))
        .setProtectedHeader(HEADER)
        .encrypt(key);
    })(),
  );

const codec = (
  keys: readonly [Uint8Array, ...(readonly Uint8Array[])],
  ttlSec: number,
  clock: ClockService,
): SessionCodecService => {
  const [sealing] = keys;
  return {
    ttlSec,
    seal: ({ principal, sid, scopes, iss, clientId, tokenRef }) =>
      // `JSON.stringify` drops an absent field, so nothing spreads them in.
      sealed(sealing, clock, ttlSec, (iat, exp) => ({
        typ: TYP,
        principal,
        tokenRef,
        sid,
        scopes,
        iss,
        clientId,
        iat,
        exp,
      })),
    unseal: (cookie) => open(keys, clock, cookie, sessionOf),
    transient: {
      // The markers last, so state a caller spelled `typ` cannot become one.
      seal: (state) =>
        sealed(sealing, clock, TRANSIENT_TTL_SEC, (iat, exp) => ({
          ...state,
          typ: TRANSIENT_TYP,
          iat,
          exp,
        })),
      unseal: (cookie) => open(keys, clock, cookie, transientOf),
    },
  };
};

/** What {@link sessionCodec} is handed. */
export type SessionCodecPins = {
  readonly keys?: readonly string[] | undefined;
  readonly ttlSec?: number;
};

/**
 * The cookie codec, from `HTTP_SESSION_KEYS` — a comma-separated list of
 * base64url 32-byte keys. The first seals, every one unseals, so rotation is
 * append, promote, drop — one rollout each, so a key is unsealable on every
 * replica before any replica seals with it; a cookie sealed with a dropped key
 * is anonymous rather than an error.
 *
 * A key that is not 32 bytes is a `ConfigInvalid` naming the variable, at boot,
 * rather than a failure at the first request.
 */

export const sessionCodec = <const O extends SessionCodecPins = Record<never, never>>(
  // `{}` only when the argument is omitted, which is when `O` is `{}` too.
  pins: O & OptionsAs<O, SessionCodecPins> = {} as never,
): Provider<
  SessionCodec,
  ConfigInvalid,
  | EnvReading<
      Unpinned<O, "keys", "HTTP_SESSION_KEYS">,
      MaybePinned<O, "keys", "HTTP_SESSION_KEYS">
    >
  | Clock
> & {
  readonly port: typeof SessionCodec;
} => {
  const schema = Config.object({
    keys: Config.pinned(pins.keys, Config.list("HTTP_SESSION_KEYS")),
  });
  // Cast for the needs alone: over generic pins the schema's own needs type
  // cannot resolve, so the annotation states the variable — required unless pinned.
  return Provider(SessionCodec)({
    inject: { env: Env, clock: Clock },
    make: ({ env, clock }): AsyncResult<SessionCodecService, ConfigInvalid> =>
      Config.parse(
        "HttpSession",
        schema,
      )(env).flatMap(({ keys }) => {
        const decoded = keys.map(decodeKey);
        // The POSITION, never the value: a key list is a secret, and "the
        // second one" is what an operator needs to fix it.
        const rejected = decoded.flatMap((key, at) => (key === undefined ? [at + 1] : []));
        const [sealing, ...rotated] = decoded.filter((key) => key !== undefined);
        return sealing === undefined || rejected.length > 0
          ? ErrAsync(
              new ConfigInvalid({
                port: "HttpSession",
                issues: [
                  {
                    message:
                      rejected.length > 0
                        ? `key ${rejected.join(", ")} of ${decoded.length} is not ${KEY_BYTES} base64url bytes (A-Z a-z 0-9 - _, no padding) — mint one with \`node -e 'console.log(require("node:crypto").randomBytes(${KEY_BYTES}).toString("base64url"))'\``
                        : `must list at least one ${KEY_BYTES}-byte base64url key`,
                    path: ["HTTP_SESSION_KEYS"],
                  },
                ],
              }),
            )
          : OkAsync(codec([sealing, ...rotated], pins.ttlSec ?? DEFAULT_TTL_SEC, clock));
      }),
  }) as never;
};

/**
 * The cookie the session travels on, and there is no option to rename it.
 *
 * `__Host-` is a prefix the BROWSER enforces — `Secure`, `Path=/`, no `Domain`
 * — which is the guarantee, and it is the name `oidc()` writes as well: the
 * scheme that READS the cookie and the answerer that SEALS it must agree, and
 * two options that must agree is the shape where they silently do not. One
 * constant both name.
 */
export const SESSION_COOKIE = "__Host-session";

export type SessionOptions<P, Scopes extends readonly string[], Pre extends string = string> = {
  /**
   * The scopes this scheme can grant, and **the only place they are written**
   * — `jwtAuthenticator`'s rule, for `jwtAuthenticator`'s reason. The grant is
   * the INTERSECTION of this vocabulary with what the session carries. Omit it
   * entirely for a scheme with no scopes.
   */
  readonly scopes?: Scopes;
  /** Validate server-side session revocation with this login’s token manager. */
  readonly tokens?: PortClassOf<string, OidcTokensService>;
  /**
   * What the session makes the caller. Answering `undefined` refuses it — the
   * hook for a session this endpoint will not take, and the default's own
   * answer to a session sealed with no principal at all.
   */
  readonly principal?: (session: Session<unknown>) => P | undefined;
  /**
   * The issuer of the login whose sessions this scheme accepts — pins
   * `<prefix>_ISSUER`, the variable that login reads too.
   */
  readonly issuer?: string | undefined;
  /**
   * That login's client id — pins `<prefix>_CLIENT_ID`. A session from another
   * issuer, another client, or none is refused.
   */
  readonly clientId?: string | undefined;
  /**
   * The prefix of both variables. Default `HTTP_OIDC`, `oidc()`'s own — a
   * scheme pairs with its login by naming the same prefix.
   */
  readonly variablePrefix?: Pre;
};

/**
 * The session-cookie scheme: a third one beside `jwtAuthenticator` and
 * `apiKeyAuthenticator`, so `requires: [{ session: [] }]` on a fragment route
 * and `authenticated({ session: [...] })` on a procedure need nothing new.
 *
 * ```ts
 * export const browserAuth = sessionAuthenticator<Identity>()({ scopes: ["orders:export"] });
 * ```
 *
 * The cookie is {@link SESSION_COOKIE} and cannot be renamed: `oidc()` seals
 * that name, so a knob here would be one half of a pair that must agree.
 *
 * It injects {@link SessionCodec} rather than holding keys of its own, so a
 * root composing this scheme without `sessionCodec()` is di's own unmet need
 * naming `SessionCodec` — and the codec that reads a cookie is the very one
 * that sealed it.
 *
 * It accepts only sessions its own login minted: the issuer and client id are
 * sealed in the session and must equal this scheme's, bound like `oidc()`'s
 * from `HTTP_OIDC_ISSUER` and `HTTP_OIDC_CLIENT_ID`, or under the same
 * `variablePrefix`. Two logins share one cookie and one key list, so the name
 * of a cookie could not keep them apart.
 *
 * No cookie, a cookie no key opens, a session past its `exp`, a session from
 * another issuer and a principal the application declined are ONE answer:
 * `Unauthenticated`, carrying no reason, which is the codec's own rule one
 * layer up.
 */
export const sessionAuthenticator =
  <P>() =>
  <const O extends SessionOptions<P, readonly string[], string> = Record<never, never>>(
    // `{}` only when the argument is omitted, which is when `O` is `{}` too.
    options: O & OptionsAs<O, SessionOptions<P, readonly string[], string>> = {} as never,
  ): Authenticator<
    P,
    ScopesOf<O>[number],
    | SessionCodec
    | (O extends { readonly tokens?: infer T } ? InstanceType<Extract<T, AnyPort>> : never)
    | EnvReading<
        | Unpinned<O, "issuer", `${PrefixOf<O, "HTTP_OIDC">}_ISSUER`>
        | Unpinned<O, "clientId", `${PrefixOf<O, "HTTP_OIDC">}_CLIENT_ID`>,
        | MaybePinned<O, "issuer", `${PrefixOf<O, "HTTP_OIDC">}_ISSUER`>
        | MaybePinned<O, "clientId", `${PrefixOf<O, "HTTP_OIDC">}_CLIENT_ID`>
      >,
    ConfigInvalid
  > => {
    type Scopes = ScopesOf<O>;
    type Pre = PrefixOf<O, "HTTP_OIDC">;
    // The vocabulary decides the answer's SHAPE, and it is read once here: a
    // scoped scheme answers an empty grant for a session that holds nothing,
    // never a bare identity.
    const vocabulary = options.scopes;
    const principalOf =
      options.principal ??
      // The codec cannot know `P`, so a payload sealed with `principal: null`
      // unseals happily; refusing it is this scheme's job.
      ((session: Session<unknown>) => (session.principal ?? undefined) as P | undefined);

    const variables = (options.variablePrefix ?? "HTTP_OIDC") as Pre;
    const schema = Config.object({
      issuer: Config.pinned(options.issuer, Config.url(`${variables}_ISSUER`)),
      clientId: Config.pinned(options.clientId, Config.string(`${variables}_CLIENT_ID`)),
    });

    // Cast for the needs alone: over a generic prefix the schema's own needs
    // type cannot resolve, so the annotation states the two variables.
    return HttpAuthenticator<P, Scopes[number]>()({
      cookie: true,
      inject: {
        codec: SessionCodec,
        env: Env,
        ...(options.tokens === undefined ? {} : { tokens: options.tokens }),
      },
      make: ({ codec, env, tokens: injectedTokens }) => {
        const tokens = injectedTokens as OidcTokensService | undefined;
        return Config.parse(
          "HttpSessionScheme",
          schema,
        )(env).map(({ issuer, clientId }) => (headers) => {
          const cookie = cookieValue(headers.cookie, SESSION_COOKIE);
          const current =
            tokens === undefined
              ? codec
                  .unseal(cookie)
                  .map((session) => (session?.tokenRef === undefined ? session : undefined))
              : // A store that cannot answer is not a caller with no session.
                tokens
                  .session(cookie)
                  .mapErrCases((matcher) =>
                    matcher.with(
                      { _tag: "OidcTokenStoreUnavailable" },
                      () => new AuthenticatorUnavailable(),
                    ),
                  );
          return current.flatMap((session) => {
            if (session?.iss !== issuer || session.clientId !== clientId)
              return ErrAsync(new Unauthenticated());
            const principal = principalOf(session);
            if (principal === undefined) return ErrAsync(new Unauthenticated());
            return OkAsync(grantOf(principal, vocabulary, session.scopes) as never);
          });
        });
      },
    }) as never;
  };
