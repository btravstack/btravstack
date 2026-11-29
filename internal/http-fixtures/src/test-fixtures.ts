import type { IncomingHttpHeaders, Server, ServerResponse } from "node:http";

import { vi } from "vitest";

/**
 * Capture the real `http.Server` instances the runtime creates, so the
 * error-listener tests can assert on the server itself without exposing it
 * through the shipped `Serving` type just for a test.
 */
export const capturedServers: Server[] = [];
let legacyKeepAliveBuffer = false;
vi.mock("node:http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:http")>();
  return {
    ...actual,
    createServer: (...args: Parameters<typeof actual.createServer>) => {
      const server = actual.createServer(...args);
      if (legacyKeepAliveBuffer) Reflect.deleteProperty(server, "keepAliveTimeoutBuffer");
      capturedServers.push(server);
      return server;
    },
  };
});

import assert from "node:assert/strict";
import { once } from "node:events";
import { Agent, createServer, request as httpRequest } from "node:http";
import { connect, type Socket } from "node:net";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { Config, Env, type ConfigInvalid, type Environment } from "@btravstack/config";
import { authenticated } from "@btravstack/contract";
import {
  Observers,
  currentUnit,
  noObserver,
  noObserverMember,
  type Attributes,
  type Operation,
  start,
  type ExitReport,
  type RuntimeStartFailed,
  type RunningApp,
  type Settle,
  type Settled,
} from "@btravstack/core";
import { Module, Port, Provider, type PortClassOf, type ServiceOf } from "@btravstack/di";
import { html, HtmxFragmentsPort, htmx } from "@btravstack/htmx-server";
import {
  ServedHosts,
  apiKeyAuthenticator,
  protectedResource,
  protectedResourcePerHost,
  type ProtectedResourceOptions,
  type ProtectedResourcePerHostOptions,
} from "@btravstack/http-server";
import {
  HttpAuthenticator,
  Unauthenticated,
  resolveRequestScheme,
  HttpChallenges,
  authenticatorPort,
  granted,
  type Authenticator,
  type AuthenticatorService,
  type Grant,
} from "@btravstack/http-server/internal";
import { HttpHandler, type HttpAnswerer } from "@btravstack/http-server/internal";
import { HttpConfig } from "@btravstack/http-server/internal";
import {
  HttpRuntime,
  DEFAULT_HEADERS_TIMEOUT_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  HttpUnit,
  _internal_httpRuntime,
  httpServer,
  type HttpInfo,
} from "@btravstack/http-server/internal";
import { jwtAuthenticator } from "@btravstack/http-server/jwt";
import { oidc, type OidcOptions, type OidcUnreachable } from "@btravstack/http-server/oidc";
import {
  oidcTokens,
  OidcTokens,
  OidcTokenStore,
  type OidcTokenStoreService,
} from "@btravstack/http-server/oidc-tokens";
import {
  SessionCodec,
  sessionAuthenticator,
  sessionCodec,
  type SessionCodecService,
} from "@btravstack/http-server/session";
import {
  ORY_CLIENT_ID,
  ORY_CLIENT_SECRET,
  ORY_ISSUER,
  ORY_REDIRECT_URI,
  ORY_SCOPE,
  sharedOry,
  type Ory,
  type OryUser,
} from "@btravstack/internal-test-infra/ory";
import { headlessLogin } from "@btravstack/internal-test-infra/ory-login";
import {
  defineHttp,
  HttpModule,
  type OrpcHttpOptions as HttpOptions,
} from "@btravstack/orpc-server";
import { http, type Implementation } from "@btravstack/orpc-server/internal";
import { bootFixture, overridden, type Boot } from "@btravstack/testing";
import { localIssuer, type LocalIssuer } from "@btravstack/testing/jwt";
import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { eventIterator, oc, type as ocType, type RouterContractClient } from "@orpc/contract";
import { CompactEncrypt, SignJWT, generateKeyPair } from "jose";
import type { IDToken } from "openid-client";
import { ErrAsync, OkAsync, fromSafePromise, type AsyncResult } from "unthrown";
import { test } from "vitest";
import { z } from "zod";

/** What a bare answerer's `handle` is, without the mount point around it. */
type Handler = HttpAnswerer["handle"];

/** That handler as the one answerer of a graph, mounted at the root. */
const answering = (handle: Handler, prefix: `/${string}` = "/") =>
  Provider.member(HttpHandler)({ inject: {}, value: { prefix, handle } });

/** Everything the unmarked fixtures below mint: no authenticators, no schemes. */
const publicApi = defineHttp();

/**
 * The transport under test with a bare listener where `http()` would put the
 * oRPC one, so the guarantees are exercised without a router in the way.
 */
const appOf = (
  handler: Handler,
  port = 0,
  securityHeaders?: HttpOptions["securityHeaders"],
  options: ConfiguredOptions = {},
) =>
  Module("App")({
    imports: [
      httpServer({
        port,
        hostname: "127.0.0.1",
        ...options,
        ...(securityHeaders === undefined ? {} : { securityHeaders }),
      }),
    ],
    provides: [answering(handler)],
    exports: [HttpRuntime, HttpHandler],
  });

/**
 * The runtime over a hand-provided `HttpConfig`, bypassing `Config` entirely —
 * the one route left to a port `listen` refuses synchronously, now that
 * `Config.port`'s own rule catches an out-of-range pin at graph build. A
 * consumer binding `HttpConfig` itself is the case that still reaches
 * `ERR_SOCKET_BAD_PORT`, and the guard exists so it arrives as a modeled
 * `RuntimeStartFailed` rather than a defect.
 */
const appOnUncheckedPort = (port: number) =>
  Module("AppOnUncheckedPort")({
    provides: [
      Provider(HttpConfig)({
        inject: {},
        value: {
          port,
          hostname: "127.0.0.1",
          bodyLimit: 0,
          streamBodyLimit: 0,
          corsOrigin: "",
          compression: false,
          headersTimeoutMs: DEFAULT_HEADERS_TIMEOUT_MS,
          requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
          keepAliveTimeoutMs: 5_000,
          keepAliveTimeoutBufferMs: undefined,
          socketTimeoutMs: 0,
        },
      }),
      Provider.member(Observers)({ inject: {}, value: noObserver }),
      Provider(HttpRuntime)({
        inject: { config: HttpConfig, observers: Observers },
        sync: ({ config, observers }) => _internal_httpRuntime(config, undefined, observers),
      }),
      answering(noop),
    ],
    exports: [HttpRuntime, HttpHandler],
  });

/** One observed operation, as an observer saw it settle. */
export type Observation = {
  readonly component: string;
  readonly name: string;
  readonly attributes: Attributes;
  readonly outcome: "ok" | "error";
  /** Only when the operation settled with one — the UNBOUNDED half, off the dimensions. */
  readonly cause?: unknown;
};

/**
 * An observer that keeps what it was handed, so a spec asserts on the
 * DIMENSIONS rather than on a vendor's exporter — and on the fact that the
 * finisher ran, which is what tells a recorded operation from a started one.
 */
const recordingObserver = (): {
  member: (operation: Operation) => Settle;
  taken: () => readonly Observation[];
} => {
  const taken: Observation[] = [];
  return {
    member:
      ({ component, name, attributes }) =>
      ({ outcome, attributes: settled, cause }) => {
        taken.push({
          component,
          name,
          attributes: { ...attributes, ...settled },
          outcome,
          ...(cause === undefined ? {} : { cause }),
        });
      },
    taken: () => taken,
  };
};

/**
 * The transport over an observer that records — the composition a deployment
 * gets by composing any observability at all, since the runtime asks for no
 * ports to be observable.
 */
const observedAppOf = (handler: Handler, member: (operation: Operation) => Settle, csrf = false) =>
  Module("ObservedApp")({
    imports: [httpServer({ port: 0, hostname: "127.0.0.1", csrf })],
    // Mounted at `/rpc`, not `/`: a path OUTSIDE it is what reaches the
    // runtime's own 404, which is the half of RED an answerer never sees.
    provides: [
      answering(handler, "/rpc"),
      Provider.member(Observers)({ inject: {}, value: member }),
    ],
    exports: [HttpRuntime, HttpHandler],
  });

/**
 * The `AuthenticatorService` inside a description, without a graph.
 *
 * `Authenticator` erases `options` to `unknown` on purpose — `defineHttp` is
 * what binds it to a port — so a unit test of an authenticator has to reach
 * through that erasure, and the shape it reaches for is the one `defineHttp`
 * itself reads.
 */
const serviceOf = <P, Scope extends string>(
  authenticator: Authenticator<P, Scope, unknown>,
  services: object = {},
): AuthenticatorService<P, Scope> =>
  (
    authenticator.options as {
      readonly sync: (services: object) => AuthenticatorService<P, Scope>;
    }
  ).sync(services);

/**
 * The `make` arm's counterpart to {@link serviceOf}: the scheme built from the
 * environment the kernel would have provided, without a graph around it.
 */
const jwtServiceOf = <P, Scope extends string>(
  authenticator: Authenticator<P, Scope, Env | Observers, ConfigInvalid>,
  env: Environment,
  // The set the graph would have handed it. Empty by default, which is a
  // deployment that composed no observability: the scheme reports into nothing
  // and costs a call.
  observers: readonly ((operation: Operation) => Settle)[] = [],
): AsyncResult<AuthenticatorService<P, Scope>, ConfigInvalid> =>
  (
    authenticator.options as {
      readonly make: (services: {
        readonly env: Environment;
        readonly observers: readonly ((operation: Operation) => Settle)[];
      }) => AsyncResult<AuthenticatorService<P, Scope>, ConfigInvalid>;
    }
  ).make({ env, observers });

/**
 * One `localIssuer`, closed when the file is done. Both issuer fixtures are
 * this: they differ only in the key pair `localIssuer` generates, which is
 * exactly what the `stranger` case needs.
 */
const localIssuerFixture = async (
  // Typed `object` so one function satisfies both fixtures' context types.
  // oxlint-disable-next-line no-empty-pattern -- Vitest parses the source and requires a destructuring pattern; this fixture depends on no other
  {}: object,
  use: (value: LocalIssuer) => Promise<void>,
): Promise<void> => {
  const local = await localIssuer({
    issuer: "https://issuer.test",
    audience: "orders-api",
  }).get();
  await use(local);
  await local.close();
};

const forgedToken =
  (issuer: LocalIssuer) =>
  ({ alg, kid = issuer.jwk.kid }: { readonly alg: "RS256" | "ES256"; readonly kid?: string }) => {
    assert.ok(kid !== undefined, "localIssuer served a JWK with no kid");
    return fromSafePromise(
      generateKeyPair(alg).then(({ privateKey }) =>
        new SignJWT({ sub: "u-1", tenant: "acme" })
          .setProtectedHeader({ alg, kid })
          .setIssuer(issuer.issuer)
          .setAudience(issuer.audience)
          .setExpirationTime("5m")
          .sign(privateKey),
      ),
    );
  };

type RecordedJwt = {
  readonly resolve: AuthenticatorService<JwtIdentity>;
  readonly taken: () => readonly Observation[];
};

const recordedJwtOf = async (issuer: LocalIssuer, jwks: string): Promise<RecordedJwt> => {
  const observer = recordingObserver();
  const resolve = (
    await jwtServiceOf(
      jwtAuthenticator<JwtIdentity>()({
        jwks,
        issuer: issuer.issuer,
        audience: issuer.audience,
        principal: jwtPrincipal,
      }),
      {},
      [observer.member],
    )
  ).getOrThrow();
  return { resolve, taken: observer.taken };
};

/**
 * The algorithm-confusion attack's own payload: `HS256` signed with the
 * PUBLISHED public key as the shared secret — the very JWK the issuer serves,
 * which is what makes it an attack anyone can mount rather than one needing a
 * key they do not have. Minted here rather than by `localIssuer`, since it is
 * the attacker's half.
 */
const hmacToken = (issuer: LocalIssuer): AsyncResult<string, never> => {
  const { kid } = issuer.jwk;
  assert.ok(kid !== undefined, "localIssuer served a JWK with no kid");
  return fromSafePromise(
    new SignJWT({ sub: "u-1", tenant: "acme" })
      .setProtectedHeader({ alg: "HS256", kid })
      .setIssuer(issuer.issuer)
      .setAudience(issuer.audience)
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(JSON.stringify(issuer.jwk))),
  );
};

/**
 * Two 32-byte keys, spelled as `HTTP_SESSION_KEYS` carries them. Fixed bytes
 * rather than random ones: a rotation test says which key sealed a cookie.
 */
export const sessionKeys = {
  alpha: Buffer.alloc(32, 0xa1).toString("base64url"),
  beta: Buffer.alloc(32, 0xb2).toString("base64url"),
};

/** The codec out of a real graph, which is the only way `SessionCodec` is built. */
const sessionCodecOf = (
  pins: Parameters<typeof sessionCodec>[0],
): AsyncResult<SessionCodecService, ConfigInvalid> =>
  Module.scoped(
    Module("SessionFixture")({
      provides: [Provider(Env)({ inject: {}, value: {} }), sessionCodec(pins)],
      exports: [SessionCodec],
    }),
    (ctx) => OkAsync(ctx.get(SessionCodec)),
  );

/**
 * A JWE under whatever header and payload a spec names, sealed with a key the
 * codec HOLDS — the confusion half: forging one needs the key, so what it
 * proves is that holding the key is not enough.
 */
const forgeSession = (
  key: string,
  header: { readonly alg: string; readonly enc: string },
  payload: unknown,
): AsyncResult<string, never> =>
  fromSafePromise(
    new CompactEncrypt(new TextEncoder().encode(JSON.stringify(payload)))
      .setProtectedHeader(header)
      .encrypt(new Uint8Array(Buffer.from(key, "base64url"))),
  );

/** What the session scheme resolves to in these specs. */
export type SessionIdentity = { readonly userId: string };

/** The `cookie` header as `node:http` delivers it: every cookie in ONE string. */
export const cookieHeader = (...cookies: readonly string[]): IncomingHttpHeaders => ({
  cookie: cookies.join("; "),
});

/** The login every session scheme here is pinned to, and every session a spec seals carries. */
export const SESSION_ISSUER = "https://login.test/";
export const SESSION_CLIENT_ID = "login-test";

/**
 * The three session schemes a spec resolves through — the default one, the same
 * over a vocabulary, and one whose application declines a session no OIDC login
 * minted. All three unseal with the codec the fixture hands them, which is the
 * codec that sealed the cookie.
 */
const defaultSession = sessionAuthenticator<SessionIdentity>()({
  issuer: SESSION_ISSUER,
  clientId: SESSION_CLIENT_ID,
});

const scopedSession = sessionAuthenticator<SessionIdentity>()({
  issuer: SESSION_ISSUER,
  clientId: SESSION_CLIENT_ID,
  scopes: ["orders:export"],
});

const sidSession = sessionAuthenticator<SessionIdentity>()({
  issuer: SESSION_ISSUER,
  clientId: SESSION_CLIENT_ID,
  principal: (session) =>
    session.sid === undefined ? undefined : (session.principal as SessionIdentity),
});

/** The `make` arm of a session scheme, built over a codec and an environment without a graph. */
const sessionServiceOf = <P, Scope extends string>(
  authenticator: Authenticator<P, Scope, Env | SessionCodec, ConfigInvalid>,
  codec: SessionCodecService,
  env: Environment = {},
): AsyncResult<AuthenticatorService<P, Scope>, ConfigInvalid> =>
  (
    authenticator.options as {
      readonly make: (services: {
        readonly codec: SessionCodecService;
        readonly env: Environment;
      }) => AsyncResult<AuthenticatorService<P, Scope>, ConfigInvalid>;
    }
  ).make({ codec, env });

/** What a spec seals with, and the three schemes that read it back. */
type SessionScheme = {
  /** Seals as the login {@link SESSION_ISSUER} and {@link SESSION_CLIENT_ID} name, unless the session names its own. */
  readonly seal: SessionCodecService["seal"];
  /** The codec's own `seal`, carrying exactly the login the session names — or none. */
  readonly sealBare: SessionCodecService["seal"];
  readonly resolve: AuthenticatorService<SessionIdentity>;
  readonly scoped: AuthenticatorService<SessionIdentity, "orders:export">;
  readonly sid: AuthenticatorService<SessionIdentity>;
  /** A scheme reading `<variablePrefix>_ISSUER` and `_CLIENT_ID` from `env`, over the same codec. */
  readonly fromEnv: (
    variablePrefix: string | undefined,
    env: Environment,
  ) => AsyncResult<AuthenticatorService<SessionIdentity>, ConfigInvalid>;
};

/**
 * One codec on a fixed key, and the schemes resolved over it — the same codec
 * on both sides, which is the composition `sessionCodec()` gives a graph.
 */
const sessionFixture = async (
  // oxlint-disable-next-line no-empty-pattern -- Vitest parses the source and requires a destructuring pattern; this fixture depends on no other
  {}: object,
  use: (value: SessionScheme) => Promise<void>,
): Promise<void> => {
  const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
  await use({
    seal: (session) => codec.seal({ iss: SESSION_ISSUER, clientId: SESSION_CLIENT_ID, ...session }),
    sealBare: codec.seal,
    resolve: (await sessionServiceOf(defaultSession, codec)).getOrThrow(),
    scoped: (await sessionServiceOf(scopedSession, codec)).getOrThrow(),
    sid: (await sessionServiceOf(sidSession, codec)).getOrThrow(),
    fromEnv: (variablePrefix, env) => {
      // One object type, not a union: the scheme infers its options as written.
      const options: { readonly variablePrefix?: string } =
        variablePrefix === undefined ? {} : { variablePrefix };
      return sessionServiceOf(sessionAuthenticator<SessionIdentity>()(options), codec, env);
    },
  });
};

/**
 * The CSRF deployments: the same two routes — a public POST and a GET behind
 * the scheme — served once under a scheme that reads a COOKIE and once under
 * one that reads a header, which is the difference the computed default keys
 * off.
 */
const csrfApi = defineHttp({
  authenticators: {
    session: sessionAuthenticator<SessionIdentity>()({
      issuer: SESSION_ISSUER,
      clientId: SESSION_CLIENT_ID,
    }),
  },
});

const csrfNoteFragment = csrfApi.HtmxPost("/note")({
  sync: () => () => OkAsync(html`<p>saved</p>`),
});

const csrfWhoamiFragment = csrfApi.HtmxGet("/whoami", { requires: [{ session: [] }] })({
  inject: {},
  sync: () => (context) => OkAsync(html`<p>${context.principal.userId}</p>`),
});

const csrfFragments = csrfApi.HtmxFragments([csrfNoteFragment, csrfWhoamiFragment]);

const csrfAppOf = (csrf: boolean | undefined) =>
  HttpModule("CsrfApp")({
    fragments: csrfFragments,
    port: 0,
    hostname: "127.0.0.1",
    ...(csrf === undefined ? {} : { csrf }),
    provides: [csrfNoteFragment, csrfWhoamiFragment, sessionCodec({ keys: [sessionKeys.alpha] })],
  });

const csrfHeaderApi = defineHttp({
  authenticators: {
    service: apiKeyAuthenticator<ServiceIdentity>()({
      keys: [{ key: "header-secret", principal: { appId: "reporting" } }],
    }),
  },
});

const csrfHeaderNoteFragment = csrfHeaderApi.HtmxPost("/note")({
  inject: {},
  sync: () => () => OkAsync(html`<p>saved</p>`),
});

const csrfHeaderWhoamiFragment = csrfHeaderApi.HtmxGet("/whoami", {
  requires: [{ service: [] }],
})({ inject: {}, sync: () => (context) => OkAsync(html`<p>${context.principal.appId}</p>`) });

const csrfHeaderFragments = csrfHeaderApi.HtmxFragments([
  csrfHeaderNoteFragment,
  csrfHeaderWhoamiFragment,
]);

const csrfHeaderAppOf = (csrf: boolean | undefined) =>
  HttpModule("CsrfHeaderApp")({
    fragments: csrfHeaderFragments,
    port: 0,
    hostname: "127.0.0.1",
    ...(csrf === undefined ? {} : { csrf }),
    provides: [csrfHeaderNoteFragment, csrfHeaderWhoamiFragment],
  });

/** The same POST under a scheme an application wrote itself, which says it reads a cookie. */
const csrfHandWrittenApi = defineHttp({
  authenticators: {
    visitor: HttpAuthenticator<SessionIdentity>()({
      cookie: true,
      inject: {},
      sync: () => (headers) =>
        headers.cookie === undefined ? ErrAsync(new Unauthenticated()) : OkAsync({ userId: "u-1" }),
    }),
  },
});

const csrfHandWrittenNoteFragment = csrfHandWrittenApi.HtmxPost("/note")({
  inject: {},
  sync: () => () => OkAsync(html`<p>saved</p>`),
});

const csrfHandWrittenAppOf = () =>
  HttpModule("CsrfHandWrittenApp")({
    fragments: csrfHandWrittenApi.HtmxFragments([csrfHandWrittenNoteFragment]),
    port: 0,
    hostname: "127.0.0.1",
    provides: [csrfHandWrittenNoteFragment],
  });

/** The two calls a CSRF test makes, and the cookie a browser would carry into them. */
export type CsrfCalls = {
  /** Where the app is listening — the `Origin` a same-origin browser would send. */
  readonly origin: string;
  /** The `cookie` header the app's own codec sealed — a real session, not a placeholder. */
  readonly cookie: string;
  readonly post: (
    headers?: Readonly<Record<string, string>>,
  ) => Promise<{ readonly status: number; readonly text: string }>;
  readonly get: (
    headers?: Readonly<Record<string, string>>,
  ) => Promise<{ readonly status: number; readonly text: string }>;
};

const csrfCallsOf = async (origin: string): Promise<CsrfCalls> => {
  const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
  const sealed = (
    await codec.seal({
      principal: { userId: "u-1" },
      iss: SESSION_ISSUER,
      clientId: SESSION_CLIENT_ID,
    })
  ).get();
  const call = async (
    method: string,
    path: string,
    headers: Readonly<Record<string, string>>,
  ): Promise<{ status: number; text: string }> => {
    const response = await fetch(`${origin}${path}`, { method, headers });
    return { status: response.status, text: await response.text() };
  };
  return {
    origin,
    cookie: `__Host-session=${sealed}`,
    post: (headers = {}) => call("POST", "/note", headers),
    get: (headers = {}) => call("GET", "/whoami", headers),
  };
};

/**
 * The login deployment: the session scheme over a vocabulary, one route
 * requiring the scheme alone and one requiring a scope no session it seals
 * holds — the pair that separates "send them to log in" from "they are logged
 * in and still may not".
 */
const loginApi = defineHttp({
  authenticators: {
    session: sessionAuthenticator<SessionIdentity>()({
      issuer: SESSION_ISSUER,
      clientId: SESSION_CLIENT_ID,
      scopes: ["orders:export"],
    }),
  },
});

const loginPrivateFragment = loginApi.HtmxGet("/private", { requires: [{ session: [] }] })({
  inject: {},
  sync: () => (context) => OkAsync(html`<p>${context.principal.userId}</p>`),
});

const loginExportsFragment = loginApi.HtmxGet("/exports", {
  requires: [{ session: ["orders:export"] }],
})({ inject: {}, sync: () => () => OkAsync(html`<p>exports</p>`) });

/**
 * A route whose FIRST segment is a parameter, declared LAST so the two named
 * routes above still win. A crafted `/\evil.com` target must not reach this
 * route after the shared pathname parser normalizes it to `/`.
 */
const loginSlugFragment = loginApi.HtmxGet("/:slug", { requires: [{ session: [] }] })({
  inject: {},
  sync: () => (_context, params) => OkAsync(html`<p>${params.slug}</p>`),
});

const loginFragments = loginApi.HtmxFragments([
  loginPrivateFragment,
  loginExportsFragment,
  loginSlugFragment,
]);

/**
 * Composed through `HttpModule` rather than a hand-rolled root, so every login
 * test also pins that `fragmentsLogin` reaches `htmx()` — a forwarded field
 * that is dropped fails these outright, where a type test would still compile.
 */
const loginAppOf = (login: `/${string}` | undefined) =>
  HttpModule("HtmxLoginApp")({
    fragments: loginFragments,
    port: 0,
    hostname: "127.0.0.1",
    ...(login === undefined ? {} : { fragmentsLogin: login }),
    provides: [
      loginPrivateFragment,
      loginExportsFragment,
      loginSlugFragment,
      sessionCodec({ keys: [sessionKeys.alpha] }),
    ],
  });

/** One call against the login deployment, and what a refusal put on the wire. */
export type LoginCalls = {
  /** The `cookie` header the app's own codec sealed — a session holding no scopes. */
  readonly cookie: string;
  readonly get: (
    path: string,
    headers?: Readonly<Record<string, string>>,
  ) => Promise<{
    readonly status: number;
    readonly location: string | null;
    readonly hxRedirect: string | null;
  }>;
};

const loginCallsOf = async (port: number): Promise<LoginCalls> => {
  const codec = (await sessionCodecOf({ keys: [sessionKeys.alpha] })).getOrThrow();
  const sealed = (
    await codec.seal({
      principal: { userId: "u-1" },
      iss: SESSION_ISSUER,
      clientId: SESSION_CLIENT_ID,
    })
  ).get();
  return {
    cookie: `__Host-session=${sealed}`,
    // `http.request`, not `fetch`: the request-target goes out VERBATIM, so a
    // path carrying a backslash reaches the answerer as the crafted target
    // rather than WHATWG-normalised on the way out — and nothing follows the
    // redirect to a login route this deployment does not serve.
    get: (path, headers = {}) =>
      new Promise((resolve, reject) => {
        const request = httpRequest(
          { host: "127.0.0.1", port, path, method: "GET", headers },
          (response) => {
            response.resume();
            response.once("end", () => {
              const hxRedirect = response.headers["hx-redirect"];
              resolve({
                status: response.statusCode ?? 0,
                location: response.headers.location ?? null,
                hxRedirect: typeof hxRedirect === "string" ? hxRedirect : null,
              });
            });
          },
        );
        request.on("error", reject);
        request.end();
      }),
  };
};

/** What the OIDC login resolves a browser to, in these specs. */
export type OidcIdentity = { readonly tenantId: string; readonly userId: string };

/**
 * What a Kratos identity arrives as through Hydra's consent handler: `sub` is
 * the identity id, `tenant` its own trait. Refusing either is what `principal`
 * answering `undefined` is for; the example application's UUIDv7 check is a
 * stricter version of the same hook.
 */
const oidcPrincipal = (claims: IDToken): OidcIdentity | undefined =>
  typeof claims["tenant"] === "string" && typeof claims.sub === "string"
    ? { tenantId: claims["tenant"], userId: claims.sub }
    : undefined;

const bffApi = defineHttp({
  authenticators: {
    session: sessionAuthenticator<OidcIdentity>()({ scopes: ["orders:export"] }),
  },
});

/**
 * The one fragment behind the session, requiring a scope nothing but the ID
 * token's own `scope` claim can have put there — so a 200 here says the tenant
 * arrived AND that the login carried the grant into the cookie.
 */
const bffRowFragment = bffApi.HtmxGet("/orders/:id/row", {
  requires: [{ session: ["orders:export"] }],
})({
  inject: {},
  sync: () => (context, params) => OkAsync(html`<p>${params.id} ${context.principal.tenantId}</p>`),
});

const bffFragments = bffApi.HtmxFragments([bffRowFragment]);

const tokenBffApi = defineHttp({
  authenticators: {
    session: sessionAuthenticator<OidcIdentity>()({
      scopes: ["orders:export"],
      tokens: OidcTokens,
    }),
  },
});
const tokenBffRow = tokenBffApi.HtmxGet("/orders/:id/row", {
  requires: [{ session: ["orders:export"] }],
})({
  sync: () => (context, params) => OkAsync(html`<p>${params.id} ${context.principal.tenantId}</p>`),
});
const tokenBffFragments = tokenBffApi.HtmxFragments([tokenBffRow]);

/**
 * `oidc()` reports each route to `Observers` and holds no logger of its own,
 * so this root composes the same recording observer the transport specs use —
 * which is what a deployment gets by composing any observability at all, since
 * the starter already contributes the no-op member and asks a root for nothing.
 */
const bffAppOf = (
  principal: (claims: IDToken) => OidcIdentity | undefined,
  member: (operation: Operation) => Settle,
  allowInsecureIssuer = false,
  tokenStore?: OidcTokenStoreService,
  options: Pick<OidcOptions<OidcIdentity>, "postLogoutRedirectUri" | "postLogout"> = {},
) =>
  HttpModule("OidcBff")({
    fragments: tokenStore === undefined ? bffFragments : tokenBffFragments,
    port: 0,
    hostname: "127.0.0.1",
    fragmentsLogin: "/auth/login",
    provides: [
      ...(tokenStore === undefined
        ? [bffRowFragment]
        : [tokenBffRow, Provider(OidcTokenStore)({ inject: {}, value: tokenStore }), oidcTokens()]),
      sessionCodec(),
      ...oidc()({
        principal,
        scope: ORY_SCOPE,
        allowInsecureIssuer,
        ...options,
        ...(tokenStore === undefined ? {} : { tokens: OidcTokens }),
      }),
      Provider.member(Observers)({ inject: {}, value: member }),
    ],
  });

/**
 * The composition the CSRF default used to miss: `oidc()` and `sessionCodec()`
 * with NO session scheme, so nothing in the graph carries `cookie: true` on an
 * authenticator's description. It still logs a browser in and still serves a
 * state-changing `POST /auth/logout` over a cookie, which is why the answerer
 * owes a `CookieSchemes` member of its own.
 */
const loginOnlyApi = defineHttp();

const loginOnlyStatusFragment = loginOnlyApi.HtmxGet("/status")({
  inject: {},
  sync: () => () => OkAsync(html`ok`),
});

const loginOnlyAppOf = (variablePrefix?: string) =>
  HttpModule("LoginOnlyApp")({
    fragments: loginOnlyApi.HtmxFragments([loginOnlyStatusFragment]),
    port: 0,
    hostname: "127.0.0.1",
    fragmentsLogin: "/auth/login",
    provides: [
      loginOnlyStatusFragment,
      sessionCodec(),
      ...oidc()({
        principal: oidcPrincipal,
        scope: ORY_SCOPE,
        ...(variablePrefix === undefined ? {} : { variablePrefix }),
      }),
    ],
  });

/**
 * What a deployment of that root sets. `HTTP_OIDC_REDIRECT_URI` is the URI
 * REGISTERED with Hydra, on its fixed port — the app itself listens on an
 * ephemeral one, and the answerer building the grant's `currentUrl` from the
 * configured value rather than from `Host` is exactly what lets the two differ.
 */
export const oidcEnv = {
  HTTP_SESSION_KEYS: sessionKeys.alpha,
  HTTP_OIDC_ISSUER: ORY_ISSUER,
  HTTP_OIDC_CLIENT_ID: ORY_CLIENT_ID,
  HTTP_OIDC_CLIENT_SECRET: ORY_CLIENT_SECRET,
  HTTP_OIDC_REDIRECT_URI: ORY_REDIRECT_URI,
} satisfies Environment;

/** One request a browser made, and everything a spec reads off the answer. */
export type Visit = {
  readonly status: number;
  readonly location: string | null;
  readonly setCookie: readonly string[];
  readonly text: string;
};

/** A browser against one deployment: a cookie jar, and nothing followed. */
export type Bff = {
  readonly origin: string;
  readonly go: (
    path: string,
    init?: { readonly method?: string; readonly headers?: Readonly<Record<string, string>> },
  ) => Promise<Visit>;
  /** Sign `user` in at Ory, from the authorization URL a `/auth/login` answer named. */
  readonly authorize: (location: string | null, user: OryUser) => Promise<URL>;
  /** The whole walk: `/auth/login<query>`, Ory, and back to this app's own callback. */
  readonly login: (user: OryUser, query?: string) => Promise<Visit>;
  /** Drop every cookie — which is what a different browser is. */
  readonly forget: () => void;
  /** What the jar holds under `name`, so a spec can re-seal a transient it was given. */
  readonly held: (name: string) => string | undefined;
  /** Put a cookie in the jar the browser never received — a tampered transient. */
  readonly plant: (name: string, value: string) => void;
  /** Every operation this deployment's observers saw settle. */
  readonly observations: () => readonly Observation[];
};

const bffOf = (origin: string, observations: () => readonly Observation[]): Bff => {
  const jar = new Map<string, string>();

  const go = async (
    path: string,
    init: { readonly method?: string; readonly headers?: Readonly<Record<string, string>> } = {},
  ): Promise<Visit> => {
    const held = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(`${origin}${path}`, {
      redirect: "manual",
      method: init.method ?? "GET",
      headers: { ...(held === "" ? {} : { cookie: held }), ...init.headers },
    });
    const setCookie = response.headers.getSetCookie();
    for (const set of setCookie) {
      const pair = set.split(";")[0] ?? "";
      const at = pair.indexOf("=");
      const value = pair.slice(at + 1);
      if (value === "") jar.delete(pair.slice(0, at).trim());
      else jar.set(pair.slice(0, at).trim(), value);
    }
    return {
      status: response.status,
      location: response.headers.get("location"),
      setCookie,
      text: await response.text(),
    };
  };

  const authorize = async (location: string | null, user: OryUser): Promise<URL> => {
    assert.ok(location !== null, "the login route answered no Location");
    return await headlessLogin({ authorizationUrl: new URL(location), user });
  };

  return {
    origin,
    go,
    authorize,
    forget: () => jar.clear(),
    held: (name) => jar.get(name),
    plant: (name, value) => {
      jar.set(name, value);
    },
    observations,
    login: async (user, query = "") => {
      const started = await go(`/auth/login${query}`);
      const back = await authorize(started.location, user);
      // The path and query only: Hydra answered a callback on the port it has
      // registered, and this deployment listens on an ephemeral one.
      return await go(`/auth/callback${back.search}`);
    },
  };
};

/** What both shipped header-borne authenticators resolve to in these specs. */
export type ServiceIdentity = { readonly appId: string };
export type JwtIdentity = { readonly tenantId: string; readonly userId: string };

/** Two issued keys, one scoped and one not, so a spec can tell which key answered. */
const apiKeys = apiKeyAuthenticator<ServiceIdentity>()({
  keys: [
    { key: "first-secret", principal: { appId: "reporting" }, scopes: ["reports:read"] },
    { key: "second-secret", principal: { appId: "billing" }, scopes: [] },
  ],
});

/** A scheme with no scope vocabulary, on a header of its own — where `scopes` is not expressible. */
const bareApiKey = apiKeyAuthenticator<ServiceIdentity>()({
  header: "x-service-key",
  keys: [{ key: "plain-secret", principal: { appId: "plain" } }],
});

const jwtPrincipal = (claims: { sub?: string; [key: string]: unknown }): JwtIdentity | undefined =>
  typeof claims["tenant"] === "string" && typeof claims.sub === "string"
    ? { tenantId: claims["tenant"], userId: claims.sub }
    : undefined;

/**
 * The JWT scheme with NOTHING pinned, served behind one fragment. Declared at
 * module scope though it trusts an issuer that does not exist yet: every option
 * arrives from `HTTP_JWT_*` at boot, which is the property under test.
 */
const envJwtApi = defineHttp({
  authenticators: { user: jwtAuthenticator<JwtIdentity>()({ principal: jwtPrincipal }) },
});

const envJwtFragment = envJwtApi.HtmxGet("/whoami", { requires: [{ user: [] }] })({
  inject: {},
  sync: () => (context) => OkAsync(html`${context.principal.userId}`),
});

const envJwtFragments = envJwtApi.HtmxFragments([envJwtFragment]);

/** No `needs` line: `HttpModule` carries `Env` for every provider in the root. */
const envJwtAppOf = () =>
  HttpModule("EnvJwtApp")({
    fragments: envJwtFragments,
    port: 0,
    hostname: "127.0.0.1",
    provides: [envJwtFragment],
  });

/** The subjects a delegated token may act for — configuration, read by `principal`. */
class TrustedSubjects extends Port("TrustedSubjects")<{ readonly subjects: readonly string[] }> {}

/**
 * A JWT scheme whose `principal` reads an injected, configured allow-list: the
 * caller is who the token names only when its subject is on the list, which
 * comes from `JWT_TRUSTED_SUBJECTS` rather than from code.
 */
const delegatedJwtAppOf = (issuer: LocalIssuer) => {
  const api = defineHttp({
    authenticators: {
      user: jwtAuthenticator<JwtIdentity>()({
        jwks: issuer.jwks,
        issuer: issuer.issuer,
        audience: issuer.audience,
        inject: { trusted: TrustedSubjects },
        principal: (claims, { trusted }) =>
          typeof claims.sub === "string" && trusted.subjects.includes(claims.sub)
            ? jwtPrincipal(claims)
            : undefined,
      }),
    },
  });
  const whoami = api.HtmxGet("/whoami", { requires: [{ user: [] }] })({
    inject: {},
    sync: () => (context) => OkAsync(html`${context.principal.userId}`),
  });
  return HttpModule("DelegatedJwtApp")({
    fragments: api.HtmxFragments([whoami]),
    port: 0,
    hostname: "127.0.0.1",
    provides: [
      Config.provider(TrustedSubjects)(
        Config.object({ subjects: Config.list("JWT_TRUSTED_SUBJECTS") }),
      ),
    ],
  });
};

/** A greeting service, so the router has a real dependency to declare. */
class Greeter extends Port("Greeter")<{ readonly greet: (name: string) => string }> {}

/** Three bare procedures, one nested — the contract is what types the implementation below and the client. */
const helloFragment = { hello: oc };
const nestedFragment = { ping: oc };
const greetingContract = oc.router({
  ...helloFragment,
  boom: oc,
  refused: oc.errors({ CONFLICT: {} }),
  nested: nestedFragment,
});

const greetingImplementation = (
  greeter: ServiceOf<Greeter>,
): Implementation<typeof greetingContract> => ({
  hello: () => OkAsync(greeter.greet("world")),
  refused: ({ errors }) => ErrAsync(errors.CONFLICT()),
  boom: () => {
    // oxlint-disable-next-line unthrown/no-throw -- the defect IS the subject under test: oRPC's own collapse to INTERNAL_SERVER_ERROR
    throw new Error("bug");
  },
  nested: { ping: () => OkAsync("pong") },
});

/** The router as a service, built from the greeter it declares — contract-first, on the starter's own router port. */
const greetingRouter = publicApi.OrpcRouter(greetingContract)({
  inject: { greeter: Greeter },
  sync: ({ greeter }) => greetingImplementation(greeter),
});

/** A one-route fragment answerer, so `scoped` can prove htmx forks the same way oRPC does. */
const scopedFragment = publicApi.HtmxGet("/frag")({
  inject: {},
  sync: () => () => OkAsync(html`ok`),
});
const scopedFragmentsProvider = publicApi.HtmxFragments([scopedFragment]);

/** The composing form's own contract, so the two arms are exercised side by side. */
const slicedContract = oc.router({ greetings: helloFragment, echoes: nestedFragment });

/**
 * Two pieces over `slicedContract` — the path is the port's name. The second is
 * minted by a DOTTED path, so the composing arm's `nest` rebuild is exercised
 * on a real request rather than only on top-level keys.
 */
export const helloController = publicApi.OrpcController(
  slicedContract,
  "greetings",
)({
  inject: { greeter: Greeter },
  sync: ({ greeter }) => ({ hello: () => OkAsync(greeter.greet("world")) }),
});

const echoesController = publicApi.OrpcController(
  slicedContract,
  "echoes.ping",
)({ sync: () => () => OkAsync("pong") });

/**
 * A router declaring no dependencies, whose `sync` records what it was handed.
 * `inject: {}` still yields one services record — empty — which an arrow
 * ignores and a rest parameter sees.
 */
const noDepsRouterRecording = () => {
  let seen: readonly unknown[] = [];
  const provider = publicApi.OrpcRouter(oc.router({ greetings: helloFragment }))({
    sync: ((...args: readonly unknown[]) => {
      seen = args;
      return { greetings: { hello: () => OkAsync("hello world") } };
    }) as never,
  });
  return { provider, handed: () => seen };
};

/** The same kind of API as `greetingRouter`, composed from pieces instead of one `sync`. */
const slicedRouter = publicApi.OrpcRouter(slicedContract)([helloController, echoesController]);

/** `HttpModule` over the composed router, mirroring `rpcAppOf`. */
const rpcSlicedAppOf = () =>
  HttpModule("RpcSlicedApp")({
    router: slicedRouter,
    port: 0,
    hostname: "127.0.0.1",
    provides: [Provider(Greeter)({ inject: {}, value: { greet: (name) => `hello ${name}` } })],
  });

/**
 * Two pieces sharing the nested parent "v1" — "v1.orders" and "v1.customers" —
 * plus one minted at the bare PROCEDURE path "health". The shared parent forces
 * `nest`'s node-reuse branch (`node[segment] ??= {}` finding a node the first
 * piece already created) to actually run, which `slicedContract`'s one dotted
 * piece above never exercises; "health" is the depth-N leaf case, a piece with
 * no fragment around it at all.
 */
const deepContract = {
  v1: { orders: { place: oc }, customers: { find: oc } },
  health: oc,
};

const v1OrdersController = publicApi.OrpcController(
  deepContract,
  "v1.orders",
)({ inject: {}, sync: () => ({ place: () => OkAsync({ id: "o-1" }) }) });
const v1CustomersController = publicApi.OrpcController(
  deepContract,
  "v1.customers",
)({ inject: {}, sync: () => ({ find: () => OkAsync({ id: "c-1" }) }) });
const deepHealthController = publicApi.OrpcController(
  deepContract,
  "health",
)({ inject: {}, sync: () => () => OkAsync({ ok: true as const }) });

const deepRouter = publicApi.OrpcRouter(deepContract)([
  v1OrdersController,
  v1CustomersController,
  deepHealthController,
]);

const rpcDeepAppOf = () =>
  HttpModule("RpcDeepApp")({
    router: deepRouter,
    port: 0,
    hostname: "127.0.0.1",
    provides: [v1OrdersController, v1CustomersController, deepHealthController],
  });

/** What this deployment knows about a caller; `defineHttp` is the only place one is stated. */
type Identity = { readonly tenantId: string; readonly userId: string };

const userAuthenticator = HttpAuthenticator<Identity>()({
  inject: {},
  sync: () => (headers) => {
    if (headers.authorization === "Bearer boom") {
      return OkAsync().map((): Identity => {
        // oxlint-disable-next-line unthrown/no-throw -- an authenticator bug IS the subject under test, and a throw inside a combinator is the only way to mint a Defect
        throw new Error("authenticator bug");
      });
    }
    return headers.authorization === "Bearer good"
      ? OkAsync({ tenantId: "t-good", userId: "u-good" })
      : ErrAsync(new Unauthenticated());
  },
});

/** One scheme, `user` — the registry every marked fixture below is typed by. */
const api = defineHttp({ authenticators: { user: userAuthenticator } });

/** One protected fragment and one public one — the marker's runtime half, end to end. */
const whoami = oc
  .input(ocType<{ readonly id: string }>())
  .output(ocType<{ readonly userId: string }>());
const ping = oc.output(ocType<{ readonly ok: true }>());
const authedContract = { orders: authenticated({ user: [] })({ whoami }), health: { ping } };

/** Counted so a test can assert the handler was never entered on a refusal. */
let authedRuns = 0;

const authedOrdersController = api.OrpcController(
  authedContract,
  "orders",
)({
  inject: {},
  sync: () => ({
    whoami: ({ context }) => {
      authedRuns += 1;
      return OkAsync({ userId: context.principal.userId });
    },
  }),
});

const authedHealthController = api.OrpcController(
  authedContract,
  "health",
)({ inject: {}, sync: () => ({ ping: () => OkAsync({ ok: true as const }) }) });

const authedRouter = api.OrpcRouter(authedContract)([
  authedOrdersController,
  authedHealthController,
]);

/**
 * The same marked contract through the whole-router form, so the scheme's own
 * key on the `inject` record is pinned.
 */
const authedWholeRouter = api.OrpcRouter(authedContract)({
  inject: { greeter: Greeter },
  sync: ({ greeter }) => ({
    orders: {
      whoami: ({ context }) => OkAsync({ userId: greeter.greet(context.principal.userId) }),
    },
    health: { ping: () => OkAsync({ ok: true as const }) },
  }),
});

/** `HttpModule` over the protected router; the authenticator rides in with it. */
const rpcAuthedAppOf = () =>
  HttpModule("RpcAuthedApp")({
    router: authedRouter,
    port: 0,
    hostname: "127.0.0.1",
    provides: [authedOrdersController, authedHealthController],
  });

/**
 * The marker on the contract's ROOT, where the walk has no `contract[key]` to
 * read it from: every leaf inherits it, the same way `Implementation<C>`'s
 * record arm inherits the enclosing requirements.
 */
const rootMarkedContract = authenticated({ user: [] })({ orders: { whoami } });

let rootMarkedRuns = 0;

const rootMarkedRouter = api.OrpcRouter(rootMarkedContract)({
  inject: {},
  sync: () => ({
    orders: {
      whoami: ({ context }) => {
        rootMarkedRuns += 1;
        return OkAsync({ userId: context.principal.userId });
      },
    },
  }),
});

const rpcRootMarkedAppOf = () =>
  HttpModule("RpcRootMarkedApp")({
    router: rootMarkedRouter,
    port: 0,
    hostname: "127.0.0.1",
  });

/**
 * The marker on the ROOT, served through a piece minted TWO LEVELS below it —
 * `FragmentAt`'s compile-time fold happens at the piece's own mint, while
 * `routerOf`'s runtime walk is seeded from the ROUTER's contract regardless of
 * how many pieces compose it; this is the one fixture where both are live at
 * once, so a disagreement between them would surface here as an auth bypass.
 */
const rootMarkedDeepContract = authenticated({ user: [] })({ v1: { orders: { whoami } } });

let rootMarkedDeepRuns = 0;

const rootMarkedDeepController = api.OrpcController(
  rootMarkedDeepContract,
  "v1.orders",
)({
  inject: {},
  sync: () => ({
    whoami: ({ context }) => {
      rootMarkedDeepRuns += 1;
      return OkAsync({ userId: context.principal.userId });
    },
  }),
});

const rootMarkedDeepRouter = api.OrpcRouter(rootMarkedDeepContract)([rootMarkedDeepController]);

const rpcRootMarkedDeepAppOf = () =>
  HttpModule("RpcRootMarkedDeepApp")({
    router: rootMarkedDeepRouter,
    port: 0,
    hostname: "127.0.0.1",
    provides: [rootMarkedDeepController],
  });

/** The other arm of `HttpAuthenticator`: one that DECLARES a dependency. */
class TokenTable extends Port("TokenTable")<(token: string) => Identity | undefined> {}

const verifying = defineHttp({
  authenticators: {
    user: HttpAuthenticator<Identity>()({
      inject: { tokens: TokenTable },
      sync:
        ({ tokens }) =>
        (headers) => {
          const claimed = tokens(headers.authorization ?? "");
          return claimed === undefined ? ErrAsync(new Unauthenticated()) : OkAsync(claimed);
        },
    }),
  },
});

const verifiedRouter = verifying.OrpcRouter({
  orders: authenticated({ user: [] })({ whoami }),
})({
  inject: {},
  sync: () => ({
    orders: { whoami: ({ context }) => OkAsync({ userId: context.principal.userId }) },
  }),
});

const rpcVerifiedAppOf = () =>
  HttpModule("RpcVerifiedApp")({
    router: verifiedRouter,
    port: 0,
    hostname: "127.0.0.1",
    imports: [
      Module("Tokens")({
        provides: [
          Provider(TokenTable)({
            inject: {},
            value: (token) =>
              token === "Bearer keyed" ? { tenantId: "t-keyed", userId: "u-keyed" } : undefined,
          }),
        ],
        exports: [TokenTable],
      }),
    ],
  });

/**
 * The substitution seam `authenticatorPort` exists for: a hand-rolled
 * composition provides its OWN authenticator on the scheme's port and never
 * spreads `router.authenticators`. The `TokenTable`-backed one is not in this
 * graph at all, which is the point — the stub composition never builds it.
 */
const rpcSubstitutedAppOf = () =>
  Module("RpcSubstitutedApp")({
    imports: [http({ port: 0, hostname: "127.0.0.1" })],
    provides: [
      verifiedRouter,
      Provider(authenticatorPort("user"))({
        inject: {},
        value: () => OkAsync({ userId: "u-stub" }),
      }),
    ],
    exports: [HttpRuntime, HttpHandler],
  });

class KindedAnonSpan extends Port("KindedAnonSpan")<{ readonly at: number }> {}
class KindedUserSpan extends Port("KindedUserSpan")<{ readonly at: number }> {}

/** Derived from the seeded principal — what a leaf reads back off `context.unit`. */
class KindedUserId extends Port("KindedUserId")<string> {}

/**
 * The two kinds' modules, counting builds and stops, the `user` one recording
 * the principal the fork seeded it with — the observable that tells "forked the
 * right kind" from "forked at all". Fresh per call, so counts start at zero.
 */
const kindedUnitsOf = <
  P extends PortClassOf<`HttpPrincipal:${string}`, { readonly userId: string }>,
>(
  principal: P,
) => {
  const counts = {
    anonymous: { builds: 0, stops: 0 },
    user: { builds: 0, stops: 0 },
  };
  const seen: unknown[] = [];
  const anonymous = Module("KindedAnonUnit")({
    provides: [
      Provider(KindedAnonSpan)({
        inject: {},
        sync: () => {
          counts.anonymous.builds += 1;
          return { at: counts.anonymous.builds };
        },
        onStop: () => {
          counts.anonymous.stops += 1;
        },
      }),
    ],
    exports: [KindedAnonSpan],
  });
  const user = Module("KindedUserUnit")({
    needs: [principal],
    provides: [
      Provider(KindedUserSpan)({
        inject: { principal },
        sync: ({ principal: injected }) => {
          counts.user.builds += 1;
          seen.push(injected);
          return { at: counts.user.builds };
        },
        onStop: () => {
          counts.user.stops += 1;
        },
      }),
      Provider(KindedUserId)({
        inject: { principal },
        sync: ({ principal: injected }) => injected.userId,
      }),
    ],
    exports: [KindedUserSpan, KindedUserId],
  });
  return { anonymous, user, counts: () => counts, seen: () => seen };
};

type KindedUnits = ReturnType<typeof kindedUnitsOf>;

/** The same scheme registry, retyped by the kinds it binds — what types `context.unit`. */
const kindedApi = api.units<{
  anonymous: KindedUnits["anonymous"];
  user: KindedUnits["user"];
}>();

/**
 * The pair that reads the fork back: a MARKED leaf declaring a port only the
 * `user` kind's module exports, beside a piece declaring no record at all. Two
 * pieces, so the array arm's nearest-piece lookup is what finds each leaf's.
 */
const unitOrdersController = kindedApi.OrpcController(
  authedContract,
  "orders",
)({
  inject: {},
  unit: { userId: KindedUserId },
  sync: () => ({ whoami: ({ context }) => OkAsync({ userId: context.unit.userId }) }),
});

const unitHealthController = kindedApi.OrpcController(
  authedContract,
  "health",
)({ inject: {}, sync: () => ({ ping: () => OkAsync({ ok: true as const }) }) });

const unitRouter = kindedApi.OrpcRouter(authedContract)([
  unitOrdersController,
  unitHealthController,
]);

/** `Bearer ${token}`, or no credentials at all when `token` is `undefined`. */
const linkOf = (origin: string, token: string | undefined) =>
  new RPCLink({
    origin,
    url: "/rpc",
    ...(token === undefined ? {} : { headers: { authorization: `Bearer ${token}` } }),
  });

/** The marker is erased from the client's view — it is a phantom key, never a procedure. */
type AuthedClient = RouterContractClient<{
  readonly orders: { readonly whoami: typeof whoami };
  readonly health: { readonly ping: typeof ping };
}>;

/** Builds and stops, per kind. */
type KindCounts = ReturnType<ReturnType<typeof kindedUnitsOf>["counts"]>;

type RootMarkedClient = RouterContractClient<{
  readonly orders: { readonly whoami: typeof whoami };
}>;

type RootMarkedDeepClient = RouterContractClient<{
  readonly v1: { readonly orders: { readonly whoami: typeof whoami } };
}>;

type DeepClient = RouterContractClient<typeof deepContract>;

/**
 * The same implementation carrying a key the contract never declared, reachable
 * only past the types: `routerOf` drops it rather than defecting on it.
 */
const strayRouter = publicApi.OrpcRouter(greetingContract)({
  inject: { greeter: Greeter },
  sync: ({ greeter }) =>
    ({ ...greetingImplementation(greeter), stray: () => OkAsync("stray") }) as ReturnType<
      typeof greetingImplementation
    >,
});

/** The starter as an application uses it: `HttpModule` sugar over a router provider. */
const rpcAppOf = (prefix?: `/${string}`, stray = false) =>
  HttpModule("RpcApp")({
    router: stray ? strayRouter : greetingRouter,
    port: 0,
    hostname: "127.0.0.1",
    ...(prefix === undefined ? {} : { prefix }),
    provides: [Provider(Greeter)({ inject: {}, value: { greet: (name) => `hello ${name}` } })],
  });

/** `rpcAppOf`'s router beside an observer that records. */
const observedRpcAppOf = (member: (operation: Operation) => Settle) =>
  HttpModule("ObservedRpcApp")({
    router: greetingRouter,
    port: 0,
    hostname: "127.0.0.1",
    provides: [
      Provider(Greeter)({ inject: {}, value: { greet: (name) => `hello ${name}` } }),
      Provider.member(Observers)({ inject: {}, value: member }),
    ],
  });

/**
 * An unrelated router and fragments, composed by ONE `HttpModule` call — a
 * proof that a root can serve both protocols from one runtime on one port.
 * Public and minimal on purpose: the gate under test is the composition, not
 * either protocol's own behaviour, which the rest of this file already
 * covers.
 */
const bothContract = oc.router({ ping: oc.output(ocType<string>()) });
const bothRouter = publicApi.OrpcRouter(bothContract)({
  inject: {},
  sync: () => ({ ping: () => OkAsync("pong") }),
});

const bothStatusFragment = publicApi.HtmxGet("/status")({
  inject: {},
  sync: () => () => OkAsync(html`<p>ok</p>`),
});
const bothFragmentsProvider = publicApi.HtmxFragments([bothStatusFragment]);

const bothProtocolsAppOf = () =>
  HttpModule("BothProtocolsApp")({
    router: bothRouter,
    fragments: bothFragmentsProvider,
    port: 0,
    hostname: "127.0.0.1",
  });

/** One procedure that streams and one that does not, so a method rule can be told apart from a path rule. */
const streamContract = oc.router({
  ticks: oc.output(eventIterator(z.object({ n: z.number() }))),
  hello: oc,
});

const streamRouterOf = (released: { value: boolean }) =>
  publicApi.OrpcRouter(streamContract)({
    inject: {},
    sync: () => ({
      ticks: ({ signal }) => {
        async function* ticks() {
          let n = 0;
          try {
            while (!signal?.aborted) {
              yield { n };
              n += 1;
              await new Promise((resolve) => setTimeout(resolve, 10));
            }
          } finally {
            released.value = true;
          }
        }
        return OkAsync(ticks());
      },
      hello: () => OkAsync("hello"),
    }),
  });

const streamAppOf = (released: { value: boolean }) =>
  HttpModule("StreamApp")({
    router: streamRouterOf(released),
    port: 0,
    hostname: "127.0.0.1",
    provides: [],
  });

/**
 * The same fragments alone, mounted off a PINNED prefix instead of the
 * default `/` — proves `fragmentsPrefix` actually reaches `htmx()` rather
 * than being silently defaulted: the fragment answers under the pinned mount
 * and nothing answers at `/`, since no router is composed to own it either.
 */
const fragmentsOnlyAppOf = () =>
  HttpModule("FragmentsOnlyApp")({
    fragments: bothFragmentsProvider,
    fragmentsPrefix: "/ui",
    port: 0,
    hostname: "127.0.0.1",
    provides: [bothStatusFragment],
  });

/**
 * A router and fragments marked with the SAME scheme through ONE `defineHttp`
 * registry — the shape `HttpModule`'s reference-dedup exists for: both
 * providers carry the identical `HttpAuthenticator:user` provider object, and
 * both protocols resolve it end to end.
 */
const sharedAuthApi = defineHttp({
  authenticators: {
    user: HttpAuthenticator<{ readonly userId: string }>()({
      inject: {},
      sync: () => (headers) =>
        headers.authorization === "Bearer good"
          ? OkAsync({ userId: "u-1" })
          : ErrAsync(new Unauthenticated()),
    }),
  },
});

const sharedAuthContract = { whoami: authenticated({ user: [] })(oc.output(ocType<string>())) };
const sharedAuthRouter = sharedAuthApi.OrpcRouter(sharedAuthContract)({
  inject: {},
  sync: () => ({ whoami: ({ context }) => OkAsync(context.principal.userId) }),
});

const sharedAuthProfileFragment = sharedAuthApi.HtmxGet("/profile", { requires: [{ user: [] }] })({
  inject: {},
  sync: () => (context) => OkAsync(html`<p>${context.principal.userId}</p>`),
});
const sharedAuthFragmentsProvider = sharedAuthApi.HtmxFragments([sharedAuthProfileFragment]);

const sharedAuthAppOf = () =>
  HttpModule("SharedAuthApp")({
    router: sharedAuthRouter,
    fragments: sharedAuthFragmentsProvider,
    port: 0,
    hostname: "127.0.0.1",
    provides: [sharedAuthProfileFragment],
  });

/**
 * Policy routes for CORS responses and the streaming GET path CSRF protects.
 */
const corsContract = oc.router({
  greet: oc.input(ocType<{ readonly name: string }>()).output(ocType<string>()),
  ticks: oc.output(eventIterator(z.object({ n: z.number() }))),
});

const corsRouter = publicApi.OrpcRouter(corsContract)({
  inject: {},
  sync: () => ({
    greet: ({ input }) => OkAsync(`hello ${input.name}`),
    ticks: () =>
      OkAsync(
        (async function* () {
          yield { n: 1 };
        })(),
      ),
  }),
});

/** The two ways a `rpcPolicy` test calls `greet`: through fetch, and raw enough to see the encoding. */
type PolicyCalls = {
  readonly url: string;
  /** `POST /rpc/greet` with `name` as its input, plus whatever headers the test adds. */
  readonly greet: (name: string, headers?: Readonly<Record<string, string>>) => Promise<Response>;
  /** `GET /rpc/ticks` — the streaming method oRPC's own CSRF plugin judges. */
  readonly read: (headers: Readonly<Record<string, string>>) => Promise<Response>;
  /**
   * The same call over `node:http` with `accept-encoding` set, answering the
   * response's `content-encoding` — fetch decodes and would hide it.
   */
  readonly encodingOf: (name: string) => Promise<string | undefined>;
};

const callsOf = (url: string): PolicyCalls => ({
  url,
  greet: (name, headers = {}) =>
    fetch(`${url}/rpc/greet`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ json: { name } }),
    }),
  read: (headers) => fetch(`${url}/rpc/ticks`, { method: "GET", headers }),
  encodingOf: (name) =>
    new Promise((resolve) => {
      const request = httpRequest(
        `${url}/rpc/greet`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "accept-encoding": "gzip, deflate" },
        },
        (response) => {
          response.resume();
          response.once("end", () => resolve(response.headers["content-encoding"]));
        },
      );
      // Resolved rather than left hanging: the test's own assertion is what
      // should report the failure, not vitest's timeout.
      request.once("error", (cause) => resolve(String(cause)));
      request.end(JSON.stringify({ json: { name } }));
    }),
});

/** The transport policy a `rpcPolicy` test configures — `http()`'s own fields. */
type PolicyOptions = Partial<
  Pick<HttpOptions, "cors" | "bodyLimit" | "compression" | "plugins" | "csrf">
>;

/** The same starter shape as `rpcAppOf`, over whatever transport policy a test configures. */
const rpcPolicyAppOf = (options: PolicyOptions) =>
  HttpModule("RpcPolicyApp")({
    router: corsRouter,
    port: 0,
    hostname: "127.0.0.1",
    ...options,
  });

/** What a `configured` spec may pin on the starter. */
type ConfiguredOptions = Partial<
  Pick<
    HttpOptions,
    | "port"
    | "hostname"
    | "headersTimeoutMs"
    | "requestTimeoutMs"
    | "keepAliveTimeoutMs"
    | "keepAliveTimeoutBufferMs"
    | "socketTimeoutMs"
  >
>;

/** Whatever `HttpConfig` the graph bound, captured by a provider that depends on it. */
class BoundConfig extends Port("BoundConfig")<{ readonly value: ServiceOf<HttpConfig> }> {}

/** The starter left to configure itself — from the environment, plus whatever `options` pins. */
const configuredAppOf = (options: ConfiguredOptions) => {
  let bound: ServiceOf<HttpConfig> | undefined;
  return {
    module: Module("ConfiguredApp")({
      imports: [httpServer({ ...options })],
      provides: [
        answering(noop),
        Provider(BoundConfig)({
          inject: { config: HttpConfig },
          sync: ({ config }) => {
            bound = config;
            return { value: config };
          },
        }),
      ],
      exports: [HttpRuntime, HttpHandler],
    }),
    config: () => bound,
  };
};

type App = RunningApp<ConfigInvalid, HttpInfo>;

/**
 * A graph serving several answerers at once — what a deployment mounting oRPC,
 * GraphQL and fragments side by side looks like, with each answerer naming
 * itself in the body so a test can tell which one took the request.
 */
const mountedAppOf = (prefixes: readonly `/${string}`[]) =>
  Module("MountedApp")({
    imports: [httpServer({ port: 0, hostname: "127.0.0.1" })],
    provides: prefixes.map((prefix) =>
      answering(
        (_request, response) => new Promise<void>((done) => response.end(prefix, () => done())),
        prefix,
      ),
    ),
    exports: [HttpRuntime, HttpHandler],
  });

/**
 * One answerer under `/app`, so a path outside it reaches the runtime's own
 * `404`: `/app/ok` is served, `/app/abort` flushes a first chunk and holds
 * until the client drops it, and anything else is declined.
 */
const churnAppOf = () =>
  Module("ChurnApp")({
    imports: [httpServer({ port: 0, hostname: "127.0.0.1" })],
    provides: [
      answering((request, response) => {
        if (request.url === "/app/ok") {
          return new Promise<void>((done) => response.end("ok", () => done()));
        }
        if (request.url === "/app/abort") {
          response.writeHead(200, { "content-type": "text/plain" });
          response.write("partial");
          return once(response, "close");
        }
        return Promise.resolve();
      }, "/app"),
    ],
    exports: [HttpRuntime, HttpHandler],
  });

const CHURN_PATHS = ["/app/ok", "/app/missing", "/nowhere", "/app/abort"] as const;

/** One request, settled once its body ended — or, for `/app/abort`, once its first chunk arrived and the client dropped it. */
const churnCall = (agent: Agent, origin: string, path: string): Promise<void> =>
  new Promise<void>((done) => {
    const request = httpRequest(`${origin}${path}`, { agent }, (response) => {
      response.on("error", () => {});
      if (path === "/app/abort") {
        response.once("data", () => {
          request.destroy();
          done();
        });
        return;
      }
      response.resume();
      response.once("end", () => done());
    });
    request.on("error", () => done());
    request.end();
  });

const noop: Handler = (_request, response, _signal) =>
  new Promise<void>((done) => response.end("ok", () => done()));

/**
 * One answerer at the root, answering as its `x-answer` header says: `ok` is
 * served, `explicit` refused through `writeHead`, the `challenged` ones refused
 * with a challenge of their own through `setHeader` or each header form
 * `writeHead` takes, and anything else refused through Node's implicit header.
 */
const refusing: Handler = async (request, response) => {
  const answer = request.headers["x-answer"];
  const scopeRefusal = typeof answer === "string" && answer.startsWith("scope");
  if (scopeRefusal || answer === "key-scoped") {
    const authenticate = Object.assign(
      () => OkAsync(granted({}, [])),
      scopeRefusal ? { bearer: true as const } : {},
    );
    await resolveRequestScheme(
      [
        { user: [answer === "scope-invalid" ? 'orders"\r\nread' : "orders:read"] },
        { user: ["orders:admin"] },
      ],
      { user: authenticate },
      request,
    );
    if (answer === "scope-then-ok")
      await resolveRequestScheme([{ user: [] }], { user: authenticate }, request);
  }
  await new Promise<void>((done) => {
    const invalid = 'Bearer error="invalid_token"';
    if (scopeRefusal && answer === "scope-explicit")
      response.writeHead(403, { "WWW-Authenticate": 'Basic realm="legacy"' });
    else if (scopeRefusal && answer === "scope-raw")
      response.writeHead(403, ["WWW-Authenticate", 'Basic realm="legacy"']);
    else if (scopeRefusal || answer === "key-scoped" || answer === "forbidden") {
      if (answer === "scope-challenged")
        response.setHeader("www-authenticate", 'Basic realm="legacy"');
      response.statusCode = 403;
    } else if (answer === "ok") response.statusCode = 200;
    else if (answer === "explicit") response.writeHead(401, { "content-type": "text/plain" });
    else if (answer === "challenged-explicit")
      response.writeHead(401, { "WWW-Authenticate": invalid });
    else if (answer === "challenged-raw") response.writeHead(401, ["WWW-Authenticate", invalid]);
    else if (answer === "challenged") {
      response.setHeader("www-authenticate", invalid);
      response.statusCode = 401;
    } else response.statusCode = 401;
    response.end(() => done());
  });
};

/** A protected resource over {@link refusing}. */
const protectedAppOf = (options: ProtectedResourceOptions) =>
  Module("ProtectedApp")({
    imports: [httpServer({ port: 0, hostname: "127.0.0.1" })],
    provides: [
      answering(refusing),
      ...protectedResource(options),
      Provider.member(HttpChallenges)({
        inject: {},
        value: { target: "https://api.test/custom", value: 'Basic realm="legacy"' },
      }),
    ],
    exports: [HttpRuntime, HttpHandler],
  });

/**
 * A resource per host over {@link refusing}, beside an application serving
 * the hosts `served` vouches for.
 */
const perHostAppOf = (
  options: ProtectedResourcePerHostOptions,
  served: ServiceOf<typeof ServedHosts>,
  handler: Handler = refusing,
) =>
  Module("PerHostApp")({
    imports: [httpServer({ port: 0, hostname: "127.0.0.1" })],
    provides: [
      answering(handler),
      ...protectedResourcePerHost(options),
      Provider(ServedHosts)({ inject: {}, value: served }),
    ],
    exports: [HttpRuntime, HttpHandler],
  });

const tenantHosts: ServiceOf<typeof ServedHosts> = (host) =>
  OkAsync(host === "tenant-a.test" || host === "tenant-b.test");

/**
 * One `GET` against a protected resource, with how to answer it and the `Host`
 * it names (`api.test` unless given), and what came back.
 */
export type ProtectedCall = (
  path: string,
  answer?:
    | "ok"
    | "explicit"
    | "challenged"
    | "challenged-explicit"
    | "challenged-raw"
    | "scope"
    | "scope-explicit"
    | "scope-raw"
    | "scope-challenged"
    | "scope-invalid"
    | "scope-then-ok"
    | "key-scoped"
    | "forbidden",
  host?: string,
  options?: {
    readonly method?: string;
    readonly body?: string;
    readonly headers?: Readonly<Record<string, string>>;
  },
) => Promise<{
  readonly status: number;
  readonly challenge: string | null;
  readonly body: string;
}>;

// `node:http` rather than `fetch`, which refuses to name a `Host`.
const protectedCallOf =
  (port: number): ProtectedCall =>
  (path, answer, host = "api.test", options = {}) =>
    new Promise((done, failed) => {
      const request = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path,
          method: options.method,
          headers: {
            host,
            ...options.headers,
            ...(answer === undefined ? {} : { "x-answer": answer }),
          },
        },
        (response) => {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", (chunk: string) => (body += chunk));
          response.on("end", () =>
            done({
              status: response.statusCode ?? 0,
              challenge: response.headers["www-authenticate"] ?? null,
              body,
            }),
          );
        },
      );
      request.on("error", failed);
      request.end(options.body);
    });

/**
 * The low-level `http()` module with a protected resource composed BESIDE it,
 * at the root, and an answerer at `/mcp` refusing every caller: what reaches
 * the runtime inside `http()` is what that module re-exports.
 */
const protectedRpcAppOf = () =>
  Module("ProtectedRpcApp")({
    needs: [Env],
    imports: [http({ port: 0, hostname: "127.0.0.1" })],
    provides: [
      greetingRouter,
      Provider(Greeter)({ inject: {}, value: { greet: (name) => `hello ${name}` } }),
      answering(
        (_request, response) =>
          new Promise<void>((done) => {
            response.statusCode = 401;
            response.end(() => done());
          }),
        "/mcp",
      ),
      ...protectedResource({
        resource: "https://api.test/mcp",
        authorizationServers: ["https://login.test/"],
      }),
    ],
    exports: [HttpRuntime, HttpHandler],
  });

/**
 * Two schemes, dedicated to the fixtures below and kept SEPARATE from `api`'s
 * own registry: `orderRowFragment` and `healthFragment` require "user",
 * `adminOnlyFragment` requires "service" — two DIFFERENT scheme names — so a
 * test can tell one route's own requirement from another's by which scheme
 * key resolved, not merely by requirement identity.
 */
const htmxUserAuthenticator = HttpAuthenticator<{ readonly userId: string }>()({
  inject: {},
  sync: () => () => OkAsync({ userId: "u-1" }),
});
const htmxServiceAuthenticator = HttpAuthenticator<{ readonly appId: string }>()({
  inject: {},
  sync: () => () => OkAsync({ appId: "a-1" }),
});
const htmxApi = defineHttp({
  authenticators: { user: htmxUserAuthenticator, service: htmxServiceAuthenticator },
});

const orderRowFragment = htmxApi.HtmxGet("/orders/:id/row", { requires: [{ user: [] }] })({
  inject: { greeter: Greeter },
  sync:
    ({ greeter }) =>
    (context, params) =>
      OkAsync(html`<tr>${greeter.greet(context.principal.userId)}:${params.id}</tr>`),
});

const healthFragment = htmxApi.HtmxGet("/health", { requires: [{ user: [] }] })({
  inject: {},
  sync: () => () => OkAsync(html`<p>ok</p>`),
});

const adminOnlyFragment = htmxApi.HtmxGet("/admin", { requires: [{ service: [] }] })({
  inject: {},
  sync: () => () => OkAsync(html`<p>admin</p>`),
});

const htmxFragmentsProvider = htmxApi.HtmxFragments([
  orderRowFragment,
  healthFragment,
  adminOnlyFragment,
]);

/** The composed port, built the way the kernel does — through a scoped graph — and read back. */
const htmxServiceOf = (): AsyncResult<ServiceOf<typeof HtmxFragmentsPort>, never> =>
  Module.scoped(
    Module("HtmxFixture")({
      provides: [
        Provider(Greeter)({ inject: {}, value: { greet: (name: string) => `hi ${name}` } }),
        orderRowFragment,
        healthFragment,
        adminOnlyFragment,
        htmxFragmentsProvider,
        ...htmxFragmentsProvider.authenticators,
      ],
      exports: [HtmxFragmentsPort],
    }),
    (ctx) => OkAsync(ctx.get(HtmxFragmentsPort)),
  );

/**
 * `htmx()` over a real listener: an unmarked GET with a path parameter, a POST
 * on the SAME path carrying an input schema (the method-is-part-of-the-match
 * pair the brief for `htmx()` names), a route requiring the scheme with no
 * scope, one requiring a scope its authenticator never grants, a POST
 * declaring no schema at all — the "hand the decoded record through" arm —
 * and a MARKED POST (`secure`), the one shape none of the others cover: a
 * route that both authenticates (so `respond` awaits first) and reads a body
 * (so it reaches `readBody` only after that await yields) — the exact window
 * a client can abort inside.
 */
const noteInput = z.object({ note: z.string() });

const htmxRuntimeAuthenticator = HttpAuthenticator<{ readonly userId: string }, "admin">()({
  inject: {},
  sync: () => (headers) => {
    if (headers.authorization === "Bearer boom") {
      return OkAsync().map((): Grant<{ readonly userId: string }, "admin"> => {
        // oxlint-disable-next-line unthrown/no-throw -- an authenticator bug IS the subject under test, and a throw inside a combinator is the only way to mint a Defect
        throw new Error("authenticator bug");
      });
    }
    return headers.authorization === "Bearer good"
      ? OkAsync(granted<{ readonly userId: string }, "admin">({ userId: "u-1" }, []))
      : ErrAsync(new Unauthenticated());
  },
});

const htmxRuntimeApi = defineHttp({ authenticators: { user: htmxRuntimeAuthenticator } });

let htmxRowGetRuns = 0;
let htmxRowUpdateRuns = 0;

/** The deps arm's own dependency — a route calling a use case, as a real slice does. */
class RowGetCounter extends Port("RowGetCounter")<{ readonly increment: () => void }> {}

const htmxRowFragment = htmxRuntimeApi.HtmxGet("/orders/:id/row")({
  inject: { counter: RowGetCounter },
  sync:
    ({ counter }) =>
    (_context, params) => {
      counter.increment();
      return OkAsync(html`<tr id="row-${params.id}">row</tr>`);
    },
});

const htmxRowUpdateFragment = htmxRuntimeApi.HtmxPost("/orders/:id/row", { input: noteInput })({
  inject: {},
  sync: () => (_context, params, input) => {
    htmxRowUpdateRuns += 1;
    return OkAsync(html`<tr id="row-${params.id}">${input.note}</tr>`);
  },
});

const htmxProfileFragment = htmxRuntimeApi.HtmxGet("/profile", { requires: [{ user: [] }] })({
  inject: {},
  sync: () => (context) => OkAsync(html`<p>hi ${context.principal.userId}</p>`),
});

const htmxAdminPanelFragment = htmxRuntimeApi.HtmxGet("/admin", {
  requires: [{ user: ["admin"] }],
})({ inject: {}, sync: () => () => OkAsync(html`<p>admin</p>`) });

const htmxEchoFragment = htmxRuntimeApi.HtmxPost("/echo")({
  inject: {},
  sync: () => (_context, _params, input) => OkAsync(html`<p>${JSON.stringify(input)}</p>`),
});

const htmxSecureFragment = htmxRuntimeApi.HtmxPost("/secure", { requires: [{ user: [] }] })({
  inject: {},
  sync: () => (context) => OkAsync(html`<p>secure ${context.principal.userId}</p>`),
});

const htmxRuntimeFragmentsProvider = htmxRuntimeApi.HtmxFragments([
  htmxRowFragment,
  htmxRowUpdateFragment,
  htmxProfileFragment,
  htmxAdminPanelFragment,
  htmxEchoFragment,
  htmxSecureFragment,
]);

/**
 * One public route and one requiring `user`, both under `htmxRuntimeApi` — the
 * pair the unit-kind tests need: an unmarked leaf opens `anonymous`, a marked
 * one opens the scheme that resolved.
 */
const htmxKindedPublicFragment = htmxRuntimeApi.HtmxGet("/kinded/public")({
  inject: {},
  sync: () => () => OkAsync(html`<p>public</p>`),
});

const htmxKindedPrivateFragment = htmxRuntimeApi.HtmxGet("/kinded/private", {
  requires: [{ user: [] }],
})({ inject: {}, sync: () => () => OkAsync(html`<p>private</p>`) });

/** The same registry, retyped by the kinds it binds — what types `context.unit`. */
const kindedHtmxApi = htmxRuntimeApi.units<{
  anonymous: KindedUnits["anonymous"];
  user: KindedUnits["user"];
}>();

/** A third route, reading a port only the `user` kind's module exports back off its fork. */
const htmxKindedWhoamiFragment = kindedHtmxApi.HtmxGet("/kinded/whoami", {
  requires: [{ user: [] }],
})({
  inject: {},
  unit: { userId: KindedUserId },
  sync: () => (context) => OkAsync(html`<p>${context.unit.userId}</p>`),
});

const htmxKindedFragmentsProvider = htmxRuntimeApi.HtmxFragments([
  htmxKindedPublicFragment,
  htmxKindedPrivateFragment,
  htmxKindedWhoamiFragment,
]);

const htmxRuntimeAppOf = (bodyLimit?: number) =>
  Module("HtmxRuntimeApp")({
    imports: [
      httpServer({
        port: 0,
        hostname: "127.0.0.1",
        ...(bodyLimit === undefined ? {} : { bodyLimit }),
      }),
    ],
    provides: [
      htmx(),
      Provider(RowGetCounter)({ inject: {}, value: { increment: () => (htmxRowGetRuns += 1) } }),
      htmxRowFragment,
      htmxRowUpdateFragment,
      htmxProfileFragment,
      htmxAdminPanelFragment,
      htmxEchoFragment,
      htmxSecureFragment,
      htmxRuntimeFragmentsProvider,
      ...htmxRuntimeFragmentsProvider.authenticators,
    ],
    exports: [HttpRuntime, HttpHandler],
  });

/**
 * The `htmx()` answerer itself, built the way the kernel does, over a
 * hand-provided `HttpConfig` rather than `httpServer()` — so a defect from a
 * request stream can be driven straight through `handle` with a synthetic
 * request, no socket involved. A real socket's premature close is racy
 * against Node's own default `clientError` response (measured), which is
 * what this seam avoids.
 */
const htmxAnswererOf = (): AsyncResult<HttpAnswerer, never> =>
  Module.scoped(
    Module("HtmxAnswererFixture")({
      provides: [
        noObserverMember,
        Provider(HttpConfig)({
          inject: {},
          value: {
            port: 0,
            hostname: "127.0.0.1",
            bodyLimit: 0,
            streamBodyLimit: 0,
            corsOrigin: "",
            compression: false,
            headersTimeoutMs: DEFAULT_HEADERS_TIMEOUT_MS,
            requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
            keepAliveTimeoutMs: 5_000,
            keepAliveTimeoutBufferMs: undefined,
            socketTimeoutMs: 0,
          },
        }),
        Provider(HttpUnit)({ inject: {}, value: {} }),
        htmx(),
        Provider(RowGetCounter)({ inject: {}, value: { increment: () => (htmxRowGetRuns += 1) } }),
        htmxRowFragment,
        htmxRowUpdateFragment,
        htmxProfileFragment,
        htmxAdminPanelFragment,
        htmxEchoFragment,
        htmxSecureFragment,
        htmxRuntimeFragmentsProvider,
        ...htmxRuntimeFragmentsProvider.authenticators,
      ],
      exports: [HttpHandler],
    }),
    (ctx) => {
      const answerer = ctx.get(HttpHandler).at(0);
      assert.ok(answerer !== undefined, "htmx() contributed no HttpHandler member");
      return OkAsync(answerer);
    },
  );

/** What a spec moving a large body needs: a source, and the memory moving it cost. */
export type Streamed = {
  /**
   * `size` zero bytes, as 64 KiB chunks of one shared buffer, so the source
   * itself allocates nothing. Every 32 MiB it pulls is a sample of a running
   * `peakGrowth`.
   */
  readonly source: (size: number) => ReadableStream<Uint8Array>;
  /** `work`'s value, and how far the live heap plus array buffers rose while it ran, sampled by `source`. */
  readonly peakGrowth: <T>(
    work: () => Promise<T>,
  ) => Promise<{ readonly value: T; readonly growth: number }>;
};

export type HttpFixtures = {
  readonly streamed: Streamed;
  readonly resourceCall: (port: number) => ProtectedCall;
  readonly scopeFragment: () => Promise<ProtectedCall>;
  /** `@btravstack/testing`'s boot: every app it starts is stopped when the test ends. */
  readonly boot: Boot;
  /**
   * Starts an app on an ephemeral port through `boot`, so its shutdown is the
   * fixture's — on every exit path, a failing assertion included.
   */
  readonly serve: (
    handler?: Handler,
    securityHeaders?: HttpOptions["securityHeaders"],
    options?: ConfiguredOptions,
  ) => Promise<{ readonly app: App; readonly origin: string }>;
  /**
   * `protectedResource()` over whatever options and environment a test hands
   * it, beside an answerer refusing every caller. Shut down by the fixture; a
   * startup failure is the test's to assert on `app.exited`.
   */
  readonly protectedApp: (options: ProtectedResourceOptions, env?: Environment) => App;
  /** The same app, booted on pins alone, as a `GET` against it. */
  readonly protectedResource: (
    options: ProtectedResourceOptions,
    env?: Environment,
  ) => Promise<ProtectedCall>;
  /** `protectedRpcAppOf()`, booted, as a `GET` against it. */
  readonly protectedRpc: () => Promise<ProtectedCall>;
  /**
   * `protectedResourcePerHost()` over whatever options, served hosts and
   * environment a test hands it, beside the same answerer. Unless given, the
   * served hosts are `tenant-a.test` and `tenant-b.test`. Shut down by the
   * fixture; a startup failure is the test's to assert on `app.exited`.
   */
  readonly perHostApp: (
    options: ProtectedResourcePerHostOptions,
    served?: ServiceOf<typeof ServedHosts>,
    env?: Environment,
  ) => App;
  /** The same app, booted, as a `GET` against it. */
  readonly perHostResource: (
    options: ProtectedResourcePerHostOptions,
    served?: ServiceOf<typeof ServedHosts>,
    env?: Environment,
  ) => Promise<ProtectedCall>;
  /**
   * A resource per host at `/mcp` over an answerer counting the requests it is
   * handed, and a `GET /mcp` through `tenant-a.test` whose client leaves once
   * `served` has been asked about the host.
   */
  readonly abandonedLookup: (
    served: ServiceOf<typeof ServedHosts>,
  ) => Promise<{ readonly entered: () => number }>;
  /**
   * An app whose starter binds `HttpConfig` from `env` (plus whatever `options`
   * pins), and what it bound. Shut down by the fixture; a startup failure is
   * the test's to assert on `app.exited`.
   */
  readonly configured: (
    env: Environment,
    options?: ConfiguredOptions,
  ) => {
    readonly app: RunningApp<ConfigInvalid, HttpInfo>;
    readonly config: () => ServiceOf<HttpConfig> | undefined;
  };
  /**
   * Opens a raw connection to `app`, sends a request line and one header, then
   * goes quiet — answering the first status line the server wrote before it
   * closed the socket, or `""` when it wrote none.
   */
  readonly stall: (app: App, request?: string) => Promise<string>;
  /**
   * The starter proper — `HttpModule` over a router provider — on an
   * ephemeral port, with a typed oRPC client pointed at it. Shut down by the
   * fixture.
   */
  readonly rpc: (
    prefix?: `/${string}`,
    /** Serve `strayRouter` — the implementation with a key the contract never declared — instead. */
    stray?: boolean,
  ) => Promise<{
    readonly origin: string;
    readonly client: RouterContractClient<typeof greetingContract>;
  }>;
  /** `rpc`'s app beside an observer keeping every `orpc` operation it settles. */
  readonly observedRpc: () => Promise<{
    readonly client: RouterContractClient<typeof greetingContract>;
    readonly taken: () => readonly (Operation & Settled)[];
  }>;
  /** An app bound to an `anonymous` unit module that counts its builds and teardowns. */
  readonly scoped: {
    readonly serve: () => Promise<{
      readonly app: App;
      readonly origin: string;
      readonly counts: () => { builds: number; stops: number };
    }>;
  };
  /** Like `scoped`, but for a fragment route — proves htmx forks the same way oRPC does. */
  readonly scopedFragment: {
    readonly serve: () => Promise<{
      readonly app: App;
      readonly origin: string;
      readonly counts: () => { builds: number; stops: number };
    }>;
  };
  /**
   * The starter over a router with one MARKED and one unmarked leaf, bound to
   * whichever kinds `serve` names — the unit-kind selection, end to end. Shut
   * down by the fixture.
   */
  /**
   * Starts the kinded root with `anonymous` bound and `user` left to fall back
   * to it, overriding the anonymous module's span inside `kind`, and answers
   * how the boot ended. Stopped by the fixture, without failing on a defect —
   * the boot defect is what a spec asserts.
   */
  readonly fallbackOverride: (
    kind: "anonymous" | "user",
  ) => AsyncResult<ExitReport, ConfigInvalid | RuntimeStartFailed>;
  readonly kindedRpc: {
    readonly serve: (kinds: readonly ("anonymous" | "user")[]) => Promise<{
      readonly clientWith: (token: string | undefined) => AuthedClient;
      readonly counts: () => KindCounts;
      readonly seen: () => readonly unknown[];
    }>;
  };
  /**
   * The same app whose marked leaf reads the forked module's export back off
   * `context.unit`, with both kinds bound.
   */
  readonly unitRecordRpc: () => Promise<{
    readonly clientWith: (token: string | undefined) => AuthedClient;
  }>;
  /** The same over htmx fragments — one public route, one requiring `user`. */
  readonly kindedHtmx: {
    readonly serve: (kinds: readonly ("anonymous" | "user")[]) => Promise<{
      readonly origin: string;
      readonly counts: () => KindCounts;
      readonly seen: () => readonly unknown[];
    }>;
  };
  /**
   * An app, serving both protocols, whose bound `anonymous` unit module fails
   * to build — the fork's own defect path, for each answerer to answer 500.
   */
  readonly brokenScoped: () => Promise<{ readonly app: App; readonly origin: string }>;
  /** An app started on an explicit port, for the failure paths. Shut down by the fixture. */
  readonly appOnPort: (port: number) => App;
  /** The same, over a hand-provided `HttpConfig` — no `Config` rule in the way. */
  readonly appOnUncheckedPort: (port: number) => App;
  readonly occupied: { readonly appOnTakenPort: App };
  /**
   * `churnAppOf` driven through `count` requests over a pooled keep-alive
   * agent, cycling `CHURN_PATHS`, and every response the server handed out.
   * Shut down by the fixture.
   */
  readonly churn: (count: number) => Promise<{
    readonly app: App;
    readonly responses: () => readonly ServerResponse[];
  }>;
  /** The `http.Server` the runtime just created. Asserted here so a test body cannot pass on an empty capture. */
  readonly boundServer: () => Server;
  readonly legacyHttp: undefined;
  /** A handler held open until `release()`, so a test can observe a unit in flight. */
  readonly gate: {
    readonly handler: Handler;
    readonly arrived: Promise<void>;
    readonly release: () => void;
  };
  readonly queuedSseGate: HttpFixtures["gate"];
  /**
   * Like `gate`, except the handler flushes its headers before holding — the
   * state `retire`'s `headersSent` branch exists for. This package's own router
   * never produces it, but a handler is free to.
   */
  readonly streamedGate: {
    readonly handler: Handler;
    readonly arrived: Promise<void>;
    readonly release: () => void;
  };
  /** A handler that records the ambient record the kernel opened for its unit. */
  readonly traced: {
    readonly handler: Handler;
    readonly seen: () => readonly (string | undefined)[];
  };
  /**
   * A raw keep-alive connection held BUSY across a drain, which `fetch` cannot
   * express: undici owns its pool and `Connection` is hop-by-hop. Busy is the
   * point — `closeIdleConnections()` reaches every IDLE connection and no others.
   */
  readonly keepAlive: {
    /**
     * `target` is written into the request line verbatim, which is the only way
     * to send one `fetch` cannot spell — the absolute form a forward proxy uses.
     */
    readonly call: (
      origin: string,
      target?: string,
    ) => Promise<{
      readonly head: () => Promise<string>;
      /** Resolves once the raw socket itself closes — the observable a header can no longer carry once it is already on the wire. */
      readonly closed: () => Promise<void>;
    }>;
    readonly stoppedAccepting: (origin: string) => Promise<void>;
  };
  /**
   * A stream procedure under the real starter, and a raw subscriber that
   * reports how the body ended — the observable that tells a reset from a
   * clean end, which an oRPC client reads as "finished".
   */
  readonly streaming: {
    readonly serve: () => Promise<{
      readonly app: App;
      readonly origin: string;
      readonly released: () => boolean;
    }>;
    readonly subscribe: (origin: string) => Promise<{
      readonly frames: () => number;
      readonly ended: Promise<"done" | "reset">;
    }>;
  };
  /** The pieces the composing router form takes, and what the unmarked router they build declares. */
  readonly controllers: {
    readonly controller: typeof helloController;
    readonly unmarkedRouterDeps: readonly string[];
  };
  /** A router declaring `inject: {}`, and what its `sync` was handed. */
  readonly noDepsRouter: {
    readonly provider: ReturnType<typeof noDepsRouterRecording>["provider"];
    readonly handed: () => readonly unknown[];
  };
  /**
   * The starter over a router composed from an array of pieces — the same
   * shape as `rpc`, but built from `slicedRouter`. Shut down by the fixture.
   */
  readonly rpcSliced: () => Promise<{
    readonly origin: string;
    readonly client: RouterContractClient<typeof slicedContract>;
  }>;
  /**
   * The starter over `deepContract` — two pieces sharing the nested "v1"
   * parent, plus one minted at the bare procedure path "health". Shut down by
   * the fixture.
   */
  readonly rpcDeep: () => Promise<{
    readonly origin: string;
    readonly client: DeepClient;
  }>;
  /**
   * The starter over a contract whose `orders` fragment is `authenticated(...)`
   * — router, controllers and authenticator all from one `defineHttp(...)`. Shut
   * down by the fixture; the run count is reset before the test body.
   */
  readonly rpcAuthed: {
    /** A typed client presenting `Bearer ${token}`, or no credentials at all when `token` is `undefined`. */
    readonly clientWith: (token: string | undefined) => AuthedClient;
    /** How many times the protected handler has been entered. */
    readonly handlerRuns: () => number;
    readonly url: string;
  };
  /**
   * The starter over a contract whose **root** is `authenticated(...)` — the
   * case no `contract[key]` lookup can see. Shut down by the fixture.
   */
  readonly rpcRootMarked: {
    readonly clientWith: (token: string | undefined) => RootMarkedClient;
    readonly handlerRuns: () => number;
  };
  /**
   * The starter over a contract marked at its **root** and served through a
   * piece minted TWO LEVELS below it (`"v1.orders"`) — the fold-vs-walk proof.
   * Shut down by the fixture.
   */
  readonly rpcRootMarkedDeep: {
    readonly clientWith: (token: string | undefined) => RootMarkedDeepClient;
    readonly handlerRuns: () => number;
  };
  /** What each `OrpcRouter` arm declares as its dependencies over the same marked contract. */
  readonly authedRouterDeps: {
    readonly composed: readonly string[];
    readonly fromDeps: readonly string[];
  };
  /** The starter over a router whose authenticator DECLARES a dependency. Shut down by the fixture. */
  readonly rpcVerified: (token: string) => RootMarkedClient;
  /** The same router with the `user` scheme's authenticator substituted on its port. Shut down by the fixture. */
  readonly rpcSubstituted: (token: string) => RootMarkedClient;
  /**
   * The starter over a one-procedure `greet` router with whatever transport
   * policy the test configures. Shut down by the fixture.
   */
  readonly rpcPolicy: (options: PolicyOptions, env?: Environment) => Promise<PolicyCalls>;
  /**
   * An app serving one answerer per prefix, each answering with its own mount
   * point, plus the origin to call it on. Shut down by the fixture.
   */
  readonly mounted: (prefixes: readonly `/${string}`[]) => Promise<{
    readonly origin: string;
    readonly at: (path: string) => Promise<{ readonly status: number; readonly body: string }>;
  }>;
  /** The same, started but not awaited — for a graph whose mounts collide. */
  readonly mountedApp: (prefixes: readonly `/${string}`[]) => App;
  /** A bare request's headers — the one argument an authenticator is handed. */
  readonly headers: IncomingHttpHeaders;
  /**
   * A graph of `httpServer()` plus one bare answerer at `prefix` answering
   * `body` — the composition `http()` cannot express. Shut down by the fixture.
   */
  readonly serveAnswerer: (
    prefix: `/${string}`,
    body: string,
  ) => Promise<{ readonly origin: string }>;
  /** The htmx fragment pieces and the port they compose into. */
  readonly htmx: {
    readonly orderRowFragment: typeof orderRowFragment;
    readonly service: () => AsyncResult<ServiceOf<typeof HtmxFragmentsPort>, never>;
  };
  /**
   * `htmx()` over a real listener — see `htmxRuntimeAppOf` for the routes it
   * serves. Shut down by the fixture; both run counts are reset before the
   * test body.
   */
  readonly htmxServer: (bodyLimit?: number) => Promise<{
    readonly origin: string;
    readonly rowGetRuns: () => number;
    readonly rowUpdateRuns: () => number;
  }>;
  /** The built `htmx()` answerer itself — see `htmxAnswererOf` for why. */
  readonly htmxAnswerer: () => AsyncResult<HttpAnswerer, never>;
  /**
   * `htmx()` over the session scheme, with `login` pinned or left off — the
   * two deployments the refusal differs between. Shut down by the fixture.
   */
  readonly loginServer: (login?: `/${string}`) => Promise<LoginCalls>;
  /**
   * The starter over `HttpModule({ router, fragments })` — both protocols from
   * one runtime on one port. Shut down by the fixture.
   */
  readonly bothProtocols: () => Promise<{
    readonly rpc: () => Promise<string>;
    readonly fragment: () => Promise<string>;
  }>;
  /**
   * The starter over `HttpModule({ fragments, fragmentsPrefix: "/ui" })` —
   * fragments alone, mounted off the pinned prefix. Shut down by the fixture.
   */
  readonly fragmentsOnly: () => Promise<{
    readonly at: (path: string) => Promise<{ readonly status: number; readonly body: string }>;
  }>;
  /**
   * `HttpModule({ router, fragments })` where both share ONE authenticator
   * through one `defineHttp` registry. Shut down by the fixture.
   */
  readonly sharedAuth: () => Promise<{
    readonly rpc: (token: string | undefined) => Promise<string>;
    readonly fragment: (token: string | undefined) => Promise<{
      readonly status: number;
      readonly body: string;
    }>;
  }>;
  /** The transport served over an observer that records what it was handed. */
  readonly observed: (
    handler: Handler,
    csrf?: boolean,
  ) => Promise<{
    readonly origin: string;
    readonly taken: () => readonly Observation[];
  }>;

  /**
   * The three Ory containers of the shared set, attached once per spec FILE —
   * they are long-lived like the rest of the set, so nothing here stops them.
   */
  readonly ory: Ory;
  /**
   * The backend-for-frontend on an ephemeral port: `oidc()` over that provider,
   * the session codec, the session scheme and one fragment behind it. The
   * argument is the `principal` under test — the default reads Ory's own
   * claims. Shut down by the fixture.
   */
  readonly bff: (
    principal?: (claims: IDToken) => OidcIdentity | undefined,
    tokenStore?: OidcTokenStoreService,
    options?: Pick<OidcOptions<OidcIdentity>, "postLogoutRedirectUri" | "postLogout">,
  ) => Promise<Bff>;
  /**
   * The same provider, but a root composing `oidc()` and `sessionCodec()` with
   * NO session scheme — so the only thing in the graph that touches a cookie is
   * the login answerer itself. What the CSRF default has to see, and did not.
   */
  readonly loginOnly: () => Promise<Bff>;
  /**
   * The same root over whatever environment a test hands it, for the two boots
   * that are meant to fail. A startup failure is the test's to assert on
   * `app.exited`.
   */
  readonly oidcApp: (
    env: Environment,
    allowInsecureIssuer?: boolean,
  ) => RunningApp<ConfigInvalid | OidcUnreachable, HttpInfo>;
  /** A second login reading `HTTP_OIDC_STAFF_*`, over whatever environment a test hands it. */
  readonly staffOidcApp: (
    env: Environment,
  ) => RunningApp<ConfigInvalid | OidcUnreachable, HttpInfo>;

  /** A JWE under a header and payload of the test's choosing, sealed with a held key. */
  readonly forgeSession: (
    key: string,
    header: { readonly alg: string; readonly enc: string },
    payload: unknown,
  ) => AsyncResult<string, never>;

  /** The session codec built through a graph, from whatever keys a test pins. */
  readonly sessionCodecOf: (
    pins: Parameters<typeof sessionCodec>[0],
  ) => AsyncResult<SessionCodecService, ConfigInvalid>;

  /** One codec on a fixed key, and the three session schemes resolved over it. */
  readonly session: SessionScheme;

  /** A local JWT issuer: a served JWKS, and a signer for every token a spec needs. */
  readonly issuer: LocalIssuer;
  /**
   * A SECOND issuer, on the same `iss` and `aud` strings and its own key pair —
   * a token it signs carries a `kid` the first issuer's JWKS publishes and a
   * signature it cannot verify.
   */
  readonly stranger: LocalIssuer;
  /** The algorithm-confusion attack's token: `HS256` over `issuer`'s published JWK. */
  readonly hmacToken: AsyncResult<string, never>;
  /**
   * A token for `issuer`'s `iss` and `aud`, signed by a fresh key of `alg`,
   * naming `kid` — `issuer`'s published one unless given.
   */
  readonly forgedToken: (header: {
    readonly alg: "RS256" | "ES256";
    readonly kid?: string;
  }) => AsyncResult<string, never>;
  /** The API-key scheme with two issued keys, resolved. */
  readonly apiKeyService: AuthenticatorService<ServiceIdentity, "reports:read">;
  /** The API-key scheme with no scope vocabulary, resolved. */
  readonly bareApiKeyService: AuthenticatorService<ServiceIdentity>;
  /** The JWT scheme with no scope vocabulary, over this file's own issuer. */
  readonly jwtService: AuthenticatorService<JwtIdentity>;
  /** The JWT scheme declaring `orders:export`, where `scopes` is required. */
  readonly scopedJwtService: AuthenticatorService<JwtIdentity, "orders:export">;
  /** The same verifier reading a custom header, outside RFC 6750 Authorization. */
  readonly customHeaderScopedJwtService: AuthenticatorService<JwtIdentity, "orders:export">;
  /**
   * The JWT scheme pointed at a JWKS endpoint that is not there, over a
   * recording observer — an ISSUER outage rather than a bad token, and the one
   * refusal this scheme is supposed to report rather than swallow.
   */
  readonly unreachableJwks: () => Promise<RecordedJwt>;
  /** The JWT scheme over `issuer`'s JWKS and a recording observer. */
  readonly recordedJwt: () => Promise<RecordedJwt>;
  /**
   * The starter over a fragment requiring a JWT scheme that pins NOTHING, on an
   * ephemeral port. Every option arrives through `env`, which is what lets the
   * scheme be declared before the issuer it trusts exists. Shut down by the
   * fixture; a startup failure is the test's to assert on `app.exited`.
   */
  readonly jwtApp: (env: Environment) => App;
  /**
   * A JWT scheme whose `principal` reads an injected allow-list, configured to
   * trust `u-1` alone; it sends a signed token and answers the response.
   */
  readonly delegatedJwt: (
    sub: string,
  ) => Promise<{ readonly status: number; readonly body: string }>;
  /**
   * The same scheme with `audience` PINNED, built from whatever environment the
   * test hands it — the pin-versus-variable question, which lives entirely
   * inside the piece's `make`.
   */
  readonly pinnedAudienceJwt: (
    env: Environment,
  ) => AsyncResult<AuthenticatorService<JwtIdentity>, ConfigInvalid>;
  /**
   * A second scheme, pinning nothing and reading `HTTP_JWT_CUSTOMER_*` rather
   * than `HTTP_JWT_*`, built from whatever environment the test hands it.
   */
  readonly customerJwt: (
    env: Environment,
  ) => AsyncResult<AuthenticatorService<JwtIdentity>, ConfigInvalid>;
  /**
   * The CSRF deployments on an ephemeral port, over whatever `csrf` a test
   * pins: `cookies` composes a session scheme, `headers` an API-key one. Shut
   * down by the fixture.
   */
  readonly csrf: {
    readonly cookies: (csrf?: boolean) => Promise<CsrfCalls>;
    readonly headers: (csrf?: boolean) => Promise<CsrfCalls>;
    readonly handWritten: () => Promise<CsrfCalls>;
  };
};

export const it = test.extend<HttpFixtures>({
  // oxlint-disable-next-line no-empty-pattern -- Vitest requires a destructuring pattern for fixtures
  legacyHttp: async ({}, use) => {
    legacyKeepAliveBuffer = true;
    await use(undefined);
    legacyKeepAliveBuffer = false;
  },
  // oxlint-disable-next-line no-empty-pattern -- vitest's fixture signature: one that names no other fixture still takes the destructured first parameter
  streamed: async ({}, use) => {
    const chunk = new Uint8Array(65_536);
    // A full collection before each sample, so what is measured is what the
    // transfer still holds rather than garbage the collector has not reached.
    // Sampled by bytes moved, not by a timer: a collection every few
    // milliseconds starved a loaded runner's transfer.
    setFlagsFromString("--expose-gc");
    const collectGarbage = runInNewContext("gc") as () => void;
    const used = (): number => {
      collectGarbage();
      const { heapUsed, arrayBuffers } = process.memoryUsage();
      return heapUsed + arrayBuffers;
    };
    let peak = 0;
    await use({
      source: (size) => {
        let sent = 0;
        return new ReadableStream<Uint8Array>({
          pull: (controller) => {
            if (sent >= size) {
              controller.close();
              return;
            }
            if (sent % 33_554_432 === 0) peak = Math.max(peak, used());
            const length = Math.min(chunk.byteLength, size - sent);
            controller.enqueue(chunk.subarray(0, length));
            sent += length;
          },
        });
      },
      peakGrowth: async (work) => {
        const before = used();
        peak = before;
        const value = await work();
        return { value, growth: Math.max(peak, used()) - before };
      },
    });
  },
  scopeFragment: async ({ boot }, use) => {
    await use(async () => {
      const api = defineHttp({
        authenticators: {
          user: HttpAuthenticator<{}, "read">()({
            bearer: true,
            inject: {},
            sync: () => () => OkAsync(granted({}, [] as readonly "read"[])),
          }),
        },
      });
      const fragment = api.HtmxGet("/scope", { requires: [{ user: ["read"] }] })({
        inject: {},
        sync: () => () => OkAsync(html`never`),
      });
      const app = boot(
        HttpModule("ScopeFragment")({
          fragments: api.HtmxFragments([fragment]),
          port: 0,
          hostname: "127.0.0.1",
          provides: [
            fragment,
            ...protectedResource({
              resource: "https://api.test/scope",
              authorizationServers: ["https://login.test/"],
            }),
          ],
        }),
      );
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return protectedCallOf(info.port);
    });
  },
  // oxlint-disable-next-line no-empty-pattern -- Vitest requires a destructuring fixture argument
  resourceCall: async ({}, use) => {
    await use(protectedCallOf);
  },
  boot: bootFixture(),

  observed: async ({ boot }, use) => {
    await use(async (handler, csrf) => {
      const observer = recordingObserver();
      const app = boot(observedAppOf(handler, observer.member, csrf));
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return { origin: `http://127.0.0.1:${info.port}`, taken: observer.taken };
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  sessionCodecOf: async ({}, use) => {
    await use(sessionCodecOf);
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  forgeSession: async ({}, use) => {
    await use(forgeSession);
  },

  session: sessionFixture,

  issuer: [localIssuerFixture, { scope: "file" }],

  // A SECOND key pair on the SAME strings — that difference is the whole
  // fixture: a token it signs carries a `kid` the first issuer's JWKS
  // publishes and a signature that JWKS cannot verify. Its own listener is
  // never fetched from.
  stranger: [localIssuerFixture, { scope: "file" }],

  hmacToken: async ({ issuer }, use) => {
    await use(hmacToken(issuer));
  },

  forgedToken: async ({ issuer }, use) => {
    await use(forgedToken(issuer));
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  apiKeyService: async ({}, use) => {
    await use(serviceOf(apiKeys));
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  bareApiKeyService: async ({}, use) => {
    await use(serviceOf(bareApiKey));
  },

  jwtService: async ({ issuer }, use) => {
    // Every option pinned, so the environment this resolves against is empty:
    // a pin is what a test states, a variable what a deployment sets.
    await use(
      (
        await jwtServiceOf(
          jwtAuthenticator<JwtIdentity>()({
            jwks: issuer.jwks,
            issuer: issuer.issuer,
            audience: issuer.audience,
            principal: jwtPrincipal,
          }),
          {},
        )
      ).getOrThrow(),
    );
  },

  scopedJwtService: async ({ issuer }, use) => {
    await use(
      (
        await jwtServiceOf(
          jwtAuthenticator<JwtIdentity>()({
            jwks: issuer.jwks,
            issuer: issuer.issuer,
            audience: issuer.audience,
            scopes: ["orders:export"],
            principal: jwtPrincipal,
          }),
          {},
        )
      ).getOrThrow(),
    );
  },

  customHeaderScopedJwtService: async ({ issuer }, use) => {
    await use(
      (
        await jwtServiceOf(
          jwtAuthenticator<JwtIdentity>()({
            jwks: issuer.jwks,
            issuer: issuer.issuer,
            audience: issuer.audience,
            scopes: ["orders:export"],
            header: "x-token",
            principal: jwtPrincipal,
          }),
          {},
        )
      ).getOrThrow(),
    );
  },

  unreachableJwks: async ({ issuer }, use) => {
    // A port nothing is listening on: the fetch fails rather than answering a
    // key set, which is what a JWKS outage is.
    await use(() => recordedJwtOf(issuer, "http://127.0.0.1:1/.well-known/jwks.json"));
  },

  recordedJwt: async ({ issuer }, use) => {
    await use(() => recordedJwtOf(issuer, issuer.jwks));
  },

  delegatedJwt: async ({ boot, issuer }, use) => {
    const app = boot(delegatedJwtAppOf(issuer), { env: { JWT_TRUSTED_SUBJECTS: "u-1" } });
    const info = (await app.runtimeInfo()).get();
    await use(async (sub) => {
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const token = await issuer.sign({ sub, tenant: "acme" }).get();
      const response = await fetch(`http://127.0.0.1:${String(info.port)}/whoami`, {
        headers: { authorization: `Bearer ${token}` },
      });
      return { status: response.status, body: await response.text() };
    });
  },

  jwtApp: async ({ boot }, use) => {
    // The environment a spec hands over, complete or not: these boots exist to
    // assert what an incomplete one gets at run time, which the type refuses.
    await use((env) => boot(envJwtAppOf(), { env: env as never }));
  },

  csrf: async ({ boot }, use) => {
    const serve = async (app: RunningApp<ConfigInvalid, HttpInfo>): Promise<CsrfCalls> => {
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return await csrfCallsOf(`http://127.0.0.1:${info.port}`);
    };
    await use({
      cookies: (csrf) => serve(boot(csrfAppOf(csrf))),
      headers: (csrf) => serve(boot(csrfHeaderAppOf(csrf))),
      handWritten: () => serve(boot(csrfHandWrittenAppOf())),
    });
  },

  pinnedAudienceJwt: async ({ issuer }, use) => {
    const authenticator = jwtAuthenticator<JwtIdentity>()({
      jwks: issuer.jwks,
      issuer: issuer.issuer,
      audience: "pinned",
      principal: jwtPrincipal,
    });
    await use((env) => jwtServiceOf(authenticator, env));
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  customerJwt: async ({}, use) => {
    const authenticator = jwtAuthenticator<JwtIdentity>()({
      variablePrefix: "HTTP_JWT_CUSTOMER",
      principal: jwtPrincipal,
    });
    await use((env) => jwtServiceOf(authenticator, env));
  },

  serve: async ({ boot }, use) => {
    await use(async (handler = noop, securityHeaders, options) => {
      const app = boot(appOf(handler, undefined, securityHeaders, options));
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return { app, origin: `http://127.0.0.1:${info.port}` };
    });
  },

  protectedApp: async ({ boot }, use) => {
    // The environment a spec hands over, complete or not, as for `jwtApp`.
    await use((options, env = {}) => boot(protectedAppOf(options), { env: env as never }));
  },

  protectedResource: async ({ protectedApp }, use) => {
    await use(async (options, env) => {
      const info = (await protectedApp(options, env).runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return protectedCallOf(info.port);
    });
  },

  perHostApp: async ({ boot }, use) => {
    await use((options, served = tenantHosts, env = {}) =>
      boot(perHostAppOf(options, served), { env: env as never }),
    );
  },

  perHostResource: async ({ perHostApp }, use) => {
    await use(async (options, served, env) => {
      const info = (await perHostApp(options, served, env).runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return protectedCallOf(info.port);
    });
  },

  abandonedLookup: async ({ boot }, use) => {
    await use(async (served) => {
      let entered = 0;
      let asked = false;
      const app = boot(
        perHostAppOf(
          { path: "/mcp", authorizationServers: ["https://login.test/"] },
          (host, signal) => {
            asked = true;
            return served(host, signal);
          },
          (request, response, signal, host) => {
            entered += 1;
            return refusing(request, response, signal, host);
          },
        ),
      );
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const request = httpRequest({
        host: "127.0.0.1",
        port: info.port,
        path: "/mcp",
        headers: { host: "tenant-a.test" },
      });
      request.on("error", () => {});
      request.end();
      await vi.waitUntil(() => asked);
      request.destroy();
      return { entered: () => entered };
    });
  },

  protectedRpc: async ({ boot }, use) => {
    await use(async () => {
      const info = (await boot(protectedRpcAppOf()).runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return protectedCallOf(info.port);
    });
  },

  configured: async ({ boot }, use) => {
    await use((env, options = {}) => {
      const { module, config } = configuredAppOf(options);
      return { app: boot(module, { env }), config };
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures require a destructuring pattern; this one depends on no other fixture
  stall: async ({}, use) => {
    await use(async (app, request = "GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n") => {
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const socket = connect(info.port, "127.0.0.1");
      await once(socket, "connect");
      socket.write(request);
      let answered = "";
      socket.on("data", (chunk: Buffer) => {
        answered += chunk.toString();
      });
      await once(socket, "close");
      return answered.split("\r\n")[0] ?? "";
    });
  },

  rpc: async ({ boot }, use) => {
    await use(async (prefix, stray) => {
      const app = boot(rpcAppOf(prefix, stray));
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const origin = `http://127.0.0.1:${info.port}`;
      const client: RouterContractClient<typeof greetingContract> = createORPCClient(
        new RPCLink({ origin, url: prefix ?? "/rpc" }),
      );
      return { origin, client };
    });
  },

  observedRpc: async ({ boot }, use) => {
    await use(async () => {
      const taken: (Operation & Settled)[] = [];
      const app = boot(
        observedRpcAppOf((operation) => (settled) => {
          if (operation.component === "orpc") taken.push({ ...operation, ...settled });
        }),
      );
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const client: RouterContractClient<typeof greetingContract> = createORPCClient(
        new RPCLink({ origin: `http://127.0.0.1:${info.port}`, url: "/rpc" }),
      );
      return { client, taken: () => taken };
    });
  },

  scoped: async ({ boot }, use) => {
    await use({
      serve: async () => {
        const counts = { builds: 0, stops: 0 };
        class Span extends Port("ScopedSpan")<{ readonly at: number }> {}
        const Unit = Module("ScopedUnit")({
          provides: [
            Provider(Span)({
              inject: {},
              sync: () => {
                counts.builds += 1;
                return { at: counts.builds };
              },
              onStop: () => {
                counts.stops += 1;
              },
            }),
          ],
          exports: [Span],
        });
        const app = boot(
          HttpModule("ScopedApp")({
            router: greetingRouter,
            port: 0,
            hostname: "127.0.0.1",
            unit: { anonymous: Unit },
            provides: [
              Provider(Greeter)({ inject: {}, value: { greet: (name) => `hello ${name}` } }),
            ],
          }),
        );
        const info = (await app.runtimeInfo()).get();
        assert.ok(info !== undefined, "the runtime published no Serving.info");
        return { app, origin: `http://127.0.0.1:${info.port}`, counts: () => counts };
      },
    });
  },

  scopedFragment: async ({ boot }, use) => {
    await use({
      serve: async () => {
        const counts = { builds: 0, stops: 0 };
        class Span extends Port("ScopedFragmentSpan")<{ readonly at: number }> {}
        const Unit = Module("ScopedFragmentUnit")({
          provides: [
            Provider(Span)({
              inject: {},
              sync: () => {
                counts.builds += 1;
                return { at: counts.builds };
              },
              onStop: () => {
                counts.stops += 1;
              },
            }),
          ],
          exports: [Span],
        });
        const app = boot(
          HttpModule("ScopedFragmentApp")({
            fragments: scopedFragmentsProvider,
            port: 0,
            hostname: "127.0.0.1",
            unit: { anonymous: Unit },
            provides: [scopedFragment],
          }),
        );
        const info = (await app.runtimeInfo()).get();
        assert.ok(info !== undefined, "the runtime published no Serving.info");
        return { app, origin: `http://127.0.0.1:${info.port}`, counts: () => counts };
      },
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures require a destructuring pattern; this one depends on no other fixture
  fallbackOverride: async ({}, use) => {
    const started: RunningApp<unknown, unknown>[] = [];
    await use((kind) => {
      const units = kindedUnitsOf(api.principals.user);
      const app = start(
        overridden(
          HttpModule("FallbackOverrideApp")({
            router: authedRouter,
            port: 0,
            hostname: "127.0.0.1",
            unit: { anonymous: units.anonymous },
            provides: [authedOrdersController, authedHealthController],
          }),
          [],
          {
            unit: { [kind]: [Provider(KindedAnonSpan)({ inject: {}, value: { at: -1 } })] },
          },
        ),
        { signals: false, probes: false, onEvent: () => {} },
      );
      started.push(app);
      return app.exited;
    });
    for (const app of started) {
      app.stop();
      await app.exited;
    }
  },

  kindedRpc: async ({ boot }, use) => {
    await use({
      serve: async (kinds) => {
        const units = kindedUnitsOf(api.principals.user);
        const app = boot(
          HttpModule("KindedRpcApp")({
            router: authedRouter,
            port: 0,
            hostname: "127.0.0.1",
            unit: Object.fromEntries(kinds.map((kind) => [kind, units[kind]])),
            provides: [authedOrdersController, authedHealthController],
          }),
        );
        const info = (await app.runtimeInfo()).get();
        assert.ok(info !== undefined, "the runtime published no Serving.info");
        const origin = `http://127.0.0.1:${info.port}`;
        return {
          clientWith: (token) => createORPCClient(linkOf(origin, token)),
          counts: units.counts,
          seen: units.seen,
        };
      },
    });
  },

  unitRecordRpc: async ({ boot }, use) => {
    await use(async () => {
      const units = kindedUnitsOf(api.principals.user);
      const app = boot(
        HttpModule("UnitRecordRpcApp")({
          router: unitRouter,
          port: 0,
          hostname: "127.0.0.1",
          unit: { anonymous: units.anonymous, user: units.user },
          provides: [unitOrdersController, unitHealthController],
        }),
      );
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const origin = `http://127.0.0.1:${info.port}`;
      return { clientWith: (token) => createORPCClient(linkOf(origin, token)) };
    });
  },

  kindedHtmx: async ({ boot }, use) => {
    await use({
      serve: async (kinds) => {
        const units = kindedUnitsOf(htmxRuntimeApi.principals.user);
        const app = boot(
          HttpModule("KindedHtmxApp")({
            fragments: htmxKindedFragmentsProvider,
            port: 0,
            hostname: "127.0.0.1",
            unit: Object.fromEntries(kinds.map((kind) => [kind, units[kind]])),
            provides: [
              htmxKindedPublicFragment,
              htmxKindedPrivateFragment,
              htmxKindedWhoamiFragment,
            ],
          }),
        );
        const info = (await app.runtimeInfo()).get();
        assert.ok(info !== undefined, "the runtime published no Serving.info");
        return {
          origin: `http://127.0.0.1:${info.port}`,
          counts: units.counts,
          seen: units.seen,
        };
      },
    });
  },

  brokenScoped: async ({ boot }, use) => {
    await use(async () => {
      class BrokenSpan extends Port("BrokenScopedSpan")<{ readonly at: number }> {}
      const Broken = Module("BrokenScopedUnit")({
        provides: [
          Provider(BrokenSpan)({
            inject: {},
            sync: () => {
              // oxlint-disable-next-line unthrown/no-throw -- the subject under test: a fork's construction failure must reach the answerer's own defect path
              throw new Error("construction-boom");
            },
          }),
        ],
        exports: [BrokenSpan],
      });
      const app = boot(
        HttpModule("BrokenScopedApp")({
          router: greetingRouter,
          fragments: scopedFragmentsProvider,
          port: 0,
          hostname: "127.0.0.1",
          unit: { anonymous: Broken },
          provides: [
            scopedFragment,
            Provider(Greeter)({ inject: {}, value: { greet: (name) => `hello ${name}` } }),
          ],
        }),
      );
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return { app, origin: `http://127.0.0.1:${info.port}` };
    });
  },

  appOnPort: async ({ boot }, use) => {
    await use((port) => boot(appOf(noop, port)));
  },

  appOnUncheckedPort: async ({ boot }, use) => {
    await use((port) => boot(appOnUncheckedPort(port)));
  },

  occupied: async ({ appOnPort }, use) => {
    const blocker = createServer();
    blocker.on("error", () => {});
    const port = await new Promise<number>((done) => {
      blocker.listen(0, "127.0.0.1", () => {
        const address = blocker.address();
        done(typeof address === "object" && address !== null ? address.port : 0);
      });
    });

    await use({ appOnTakenPort: appOnPort(port) });

    blocker.close();
  },

  churn: async ({ boot }, use) => {
    const agent = new Agent({ keepAlive: true, maxSockets: 32 });
    await use(async (count) => {
      const app = boot(churnAppOf());
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const server = capturedServers.at(-1);
      assert.ok(server !== undefined, "the node:http mock did not intercept createServer");
      const responses: ServerResponse[] = [];
      server.on("request", (_request, response: ServerResponse) => responses.push(response));
      const origin = `http://127.0.0.1:${info.port}`;
      for (let sent = 0; sent < count; sent += 50) {
        await Promise.all(
          Array.from({ length: Math.min(50, count - sent) }, (_, index) =>
            churnCall(agent, origin, CHURN_PATHS[(sent + index) % CHURN_PATHS.length]!),
          ),
        );
      }
      return { app, responses: () => responses };
    });
    agent.destroy();
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  boundServer: async ({}, use) => {
    await use(() => {
      const server = capturedServers.at(-1);
      assert.ok(server !== undefined, "the node:http mock did not intercept createServer");
      return server;
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  gate: async ({}, use) => {
    let entered!: () => void;
    const arrived = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let open!: () => void;
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });

    await use({
      handler: (_request, response, _signal) => {
        entered();
        return held.then(() => new Promise<void>((done) => response.end("late", () => done())));
      },
      arrived,
      release: () => open(),
    });

    open();
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  streamedGate: async ({}, use) => {
    let entered!: () => void;
    const arrived = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let open!: () => void;
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });

    await use({
      handler: (_request, response, _signal) => {
        response.writeHead(200);
        entered();
        return held.then(() => new Promise<void>((done) => response.end("late", () => done())));
      },
      arrived,
      release: () => open(),
    });

    open();
  },

  // oxlint-disable-next-line no-empty-pattern -- Vitest fixture has no dependencies
  queuedSseGate: async ({}, use) => {
    let entered!: () => void;
    const arrived = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let open!: () => void;
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });
    await use({
      handler: (_request, response) => {
        response.setHeader("Content-Type", "text/event-stream");
        entered();
        return held.then(() => {
          if (!response.destroyed) response.end("data: late\n\n");
        });
      },
      arrived,
      release: () => open(),
    });
    open();
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  traced: async ({}, use) => {
    const seen: (string | undefined)[] = [];
    await use({
      handler: (_request, response, _signal) => {
        seen.push(currentUnit()?.traceId);
        return new Promise<void>((done) => response.end("ok", () => done()));
      },
      seen: () => seen,
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  keepAlive: async ({}, use) => {
    const opened: Socket[] = [];
    const portOf = (origin: string): number => Number(new URL(origin).port);

    await use({
      call: async (origin, target = "/") => {
        const socket = connect(portOf(origin), "127.0.0.1");
        // A raw socket with no `'error'` listener throws on reset, and the drain
        // under test resets it by design.
        socket.on("error", () => {});
        opened.push(socket);
        await once(socket, "connect");

        let received = "";
        const head = new Promise<string>((resolve) => {
          socket.on("data", (chunk: Buffer) => {
            received += chunk.toString("utf8");
            const end = received.indexOf("\r\n\r\n");
            if (end !== -1) resolve(received.slice(0, end));
          });
        });
        const closed = once(socket, "close").then(() => undefined);

        socket.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n`);
        return { head: () => head, closed: () => closed };
      },
      // A fresh connection being refused is the only honest observable: the phase
      // moves to `"draining"` a tick before `stopAccepting` runs.
      stoppedAccepting: async (origin) => {
        const port = portOf(origin);
        await vi.waitUntil(async () => {
          const probe = connect(port, "127.0.0.1");
          const refused = await new Promise<boolean>((resolve) => {
            probe.once("connect", () => resolve(false));
            probe.once("error", () => resolve(true));
          });
          probe.destroy();
          return refused;
        });
      },
    });

    for (const socket of opened) socket.destroy();
  },

  streaming: async ({ boot }, use) => {
    await use({
      serve: async () => {
        const released = { value: false };
        const app = boot(streamAppOf(released), { drainTimeoutMs: 200 });
        const info = (await app.runtimeInfo()).get();
        assert.ok(info !== undefined, "the runtime published no Serving.info");
        return {
          app,
          origin: `http://127.0.0.1:${info.port}`,
          released: () => released.value,
        };
      },
      subscribe: async (origin) => {
        const response = await fetch(`${origin}/rpc/ticks`, {
          method: "POST",
          headers: { "content-type": "application/json", accept: "text/event-stream" },
          body: "{}",
        });
        assert.ok(response.body !== null, "the stream has no body");
        const reader = response.body.getReader();
        let frames = 0;
        const ended = (async (): Promise<"done" | "reset"> => {
          try {
            for (;;) {
              const { done } = await reader.read();
              if (done) return "done";
              frames += 1;
            }
          } catch {
            return "reset";
          }
        })();
        return { frames: () => frames, ended };
      },
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures require a destructuring pattern; this one depends on no other fixture
  controllers: async ({}, use) => {
    await use({
      controller: helloController,
      unmarkedRouterDeps: slicedRouter.deps.map((dep) => dep.portId),
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  noDepsRouter: async ({}, use) => {
    await use(noDepsRouterRecording());
  },

  rpcSliced: async ({ boot }, use) => {
    await use(async () => {
      const app = boot(rpcSlicedAppOf());
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const origin = `http://127.0.0.1:${info.port}`;
      const client: RouterContractClient<typeof slicedContract> = createORPCClient(
        new RPCLink({ origin, url: "/rpc" }),
      );
      return { origin, client };
    });
  },

  rpcDeep: async ({ boot }, use) => {
    await use(async () => {
      const app = boot(rpcDeepAppOf());
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const origin = `http://127.0.0.1:${info.port}`;
      const client: DeepClient = createORPCClient(new RPCLink({ origin, url: "/rpc" }));
      return { origin, client };
    });
  },

  rpcAuthed: async ({ boot }, use) => {
    const app = boot(rpcAuthedAppOf());
    const info = (await app.runtimeInfo()).get();
    assert.ok(info !== undefined, "the runtime published no Serving.info");
    const origin = `http://127.0.0.1:${info.port}`;
    authedRuns = 0;

    await use({
      clientWith: (token) => createORPCClient(linkOf(origin, token)),
      handlerRuns: () => authedRuns,
      url: `${origin}/rpc`,
    });
  },

  rpcRootMarked: async ({ boot }, use) => {
    const app = boot(rpcRootMarkedAppOf());
    const info = (await app.runtimeInfo()).get();
    assert.ok(info !== undefined, "the runtime published no Serving.info");
    const origin = `http://127.0.0.1:${info.port}`;
    rootMarkedRuns = 0;

    await use({
      clientWith: (token) => createORPCClient(linkOf(origin, token)),
      handlerRuns: () => rootMarkedRuns,
    });
  },

  rpcRootMarkedDeep: async ({ boot }, use) => {
    const app = boot(rpcRootMarkedDeepAppOf());
    const info = (await app.runtimeInfo()).get();
    assert.ok(info !== undefined, "the runtime published no Serving.info");
    const origin = `http://127.0.0.1:${info.port}`;
    rootMarkedDeepRuns = 0;

    await use({
      clientWith: (token) => createORPCClient(linkOf(origin, token)),
      handlerRuns: () => rootMarkedDeepRuns,
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  authedRouterDeps: async ({}, use) => {
    await use({
      composed: authedRouter.deps.map((dep) => dep.portId),
      fromDeps: authedWholeRouter.deps.map((dep) => dep.portId),
    });
  },

  rpcVerified: async ({ boot }, use) => {
    const app = boot(rpcVerifiedAppOf());
    const info = (await app.runtimeInfo()).get();
    assert.ok(info !== undefined, "the runtime published no Serving.info");
    const origin = `http://127.0.0.1:${info.port}`;
    await use((token) => createORPCClient(linkOf(origin, token)));
  },

  rpcSubstituted: async ({ boot }, use) => {
    const app = boot(rpcSubstitutedAppOf());
    const info = (await app.runtimeInfo()).get();
    assert.ok(info !== undefined, "the runtime published no Serving.info");
    const origin = `http://127.0.0.1:${info.port}`;
    await use((token) => createORPCClient(linkOf(origin, token)));
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  headers: async ({}, use) => {
    await use({});
  },

  mountedApp: async ({ boot }, use) => {
    await use((prefixes) => boot(mountedAppOf(prefixes)));
  },

  mounted: async ({ boot }, use) => {
    await use(async (prefixes) => {
      const app = boot(mountedAppOf(prefixes));
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const origin = `http://127.0.0.1:${info.port}`;
      return {
        origin,
        at: async (path) => {
          const response = await fetch(`${origin}${path}`);
          return { status: response.status, body: await response.text() };
        },
      };
    });
  },

  rpcPolicy: async ({ boot }, use) => {
    await use(async (options, env = {}) => {
      const app = boot(rpcPolicyAppOf(options), { env });
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return callsOf(`http://127.0.0.1:${info.port}`);
    });
  },

  serveAnswerer: async ({ boot }, use) => {
    await use(async (prefix, body) => {
      const app = boot(
        Module("AnswererOnly")({
          imports: [httpServer({ port: 0, hostname: "127.0.0.1" })],
          provides: [
            answering(
              (_request, response) => new Promise<void>((done) => response.end(body, () => done())),
              prefix,
            ),
          ],
          exports: [HttpRuntime, HttpHandler],
        }),
      );
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return { origin: `http://127.0.0.1:${info.port}` };
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  htmx: async ({}, use) => {
    await use({ orderRowFragment, service: htmxServiceOf });
  },

  htmxServer: async ({ boot }, use) => {
    await use(async (bodyLimit) => {
      htmxRowGetRuns = 0;
      htmxRowUpdateRuns = 0;
      const app = boot(htmxRuntimeAppOf(bodyLimit));
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return {
        origin: `http://127.0.0.1:${info.port}`,
        rowGetRuns: () => htmxRowGetRuns,
        rowUpdateRuns: () => htmxRowUpdateRuns,
      };
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  htmxAnswerer: async ({}, use) => {
    await use(htmxAnswererOf);
  },

  loginServer: async ({ boot }, use) => {
    await use(async (login) => {
      const app = boot(loginAppOf(login));
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return await loginCallsOf(info.port);
    });
  },

  ory: [
    // oxlint-disable-next-line no-empty-pattern -- see above
    async ({}, use) => {
      await use(await sharedOry());
    },
    { scope: "file" },
  ],

  bff: async ({ boot, ory: _ory }, use) => {
    await use(async (principal = oidcPrincipal, tokenStore, options) => {
      const observer = recordingObserver();
      const app = boot(bffAppOf(principal, observer.member, false, tokenStore, options), {
        env: oidcEnv,
      });
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return bffOf(`http://127.0.0.1:${info.port}`, observer.taken);
    });
  },

  loginOnly: async ({ boot, ory: _ory }, use) => {
    await use(async () => {
      const app = boot(loginOnlyAppOf(), { env: oidcEnv });
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      return bffOf(`http://127.0.0.1:${info.port}`, () => []);
    });
  },

  // No `ory` dependency: both boots this serves fail before anything is
  // fetched, and a fixture is only built by a test that names it.
  oidcApp: async ({ boot }, use) => {
    await use((env, allowInsecureIssuer) =>
      boot(bffAppOf(oidcPrincipal, recordingObserver().member, allowInsecureIssuer), {
        // Complete or not: these boots assert what an incomplete environment
        // gets at run time, which the type refuses.
        env: env as never,
      }),
    );
  },

  staffOidcApp: async ({ boot }, use) => {
    // The environment a spec hands over, complete or not: these boots exist to
    // assert what an incomplete one gets at run time, which the type refuses.
    await use((env) => boot(loginOnlyAppOf("HTTP_OIDC_STAFF"), { env: env as never }));
  },

  bothProtocols: async ({ boot }, use) => {
    await use(async () => {
      const app = boot(bothProtocolsAppOf());
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const origin = `http://127.0.0.1:${info.port}`;
      const client: RouterContractClient<typeof bothContract> = createORPCClient(
        new RPCLink({ origin, url: "/rpc" }),
      );
      return {
        rpc: () => client.ping(),
        fragment: async () => (await fetch(`${origin}/status`)).text(),
      };
    });
  },

  fragmentsOnly: async ({ boot }, use) => {
    await use(async () => {
      const app = boot(fragmentsOnlyAppOf());
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const origin = `http://127.0.0.1:${info.port}`;
      return {
        at: async (path) => {
          const response = await fetch(`${origin}${path}`);
          return { status: response.status, body: await response.text() };
        },
      };
    });
  },

  sharedAuth: async ({ boot }, use) => {
    await use(async () => {
      const app = boot(sharedAuthAppOf());
      const info = (await app.runtimeInfo()).get();
      assert.ok(info !== undefined, "the runtime published no Serving.info");
      const origin = `http://127.0.0.1:${info.port}`;
      const clientWith = (token: string | undefined) =>
        createORPCClient<RouterContractClient<typeof sharedAuthContract>>(linkOf(origin, token));
      return {
        rpc: (token) => clientWith(token).whoami(),
        fragment: async (token) => {
          const response = await fetch(
            `${origin}/profile`,
            token === undefined ? {} : { headers: { authorization: `Bearer ${token}` } },
          );
          return { status: response.status, body: await response.text() };
        },
      };
    });
  },
});
