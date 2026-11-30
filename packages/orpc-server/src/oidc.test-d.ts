// The type half of the login answerer: it is TWO providers — one member of the
// HTTP set port, and the `CookieSchemes` member that turns the runtime's `csrf`
// default on for a cookie-reading surface — so a root spreads it. Its needs are
// the environment and the CODEC's port, so a root that composes it without
// `sessionCodec()` is di's own unmet need, and `principal` is the one option it
// cannot be built without. Each `@ts-expect-error` is an assertion.
import { Env, type ConfigInvalid, type EnvReading } from "@btravstack/config";
import { Clock, start, type Observers } from "@btravstack/core";
import { Module, Port, type AnyProvider, type Provider } from "@btravstack/di";
import { html } from "@btravstack/htmx-server";
import { HttpHandler } from "@btravstack/http-server";
import { HttpRuntime } from "@btravstack/http-server";
import { oidc, type OidcUnreachable } from "@btravstack/http-server/oidc";
import { SessionCodec, sessionAuthenticator, sessionCodec } from "@btravstack/http-server/session";
import { defineHttp } from "@btravstack/orpc-server";
import { HttpModule } from "@btravstack/orpc-server";
import { http } from "@btravstack/orpc-server/internal";
import { oc } from "@orpc/contract";
import type { IDToken } from "openid-client";
import { OkAsync } from "unthrown";
import { expectTypeOf } from "vitest";

type Identity = { readonly tenantId: string; readonly userId: string };

const identityOf = (claims: IDToken): Identity | undefined =>
  typeof claims["tenant"] === "string" && typeof claims.sub === "string"
    ? { tenantId: claims["tenant"], userId: claims.sub }
    : undefined;

// Nothing pinned: the four values arrive from `HTTP_OIDC_*`, so the provider
// needs `Env` requiring them beside `SessionCodec` — and `Observers`, the set port every
// per-operation starter here reports to, which costs a root nothing because
// `httpServer` already contributes the no-op member and exports the port.
// Both ways a boot can refuse are on the error channel.
expectTypeOf(oidc()({ principal: identityOf })).toEqualTypeOf<
  readonly [
    Provider<
      HttpHandler,
      ConfigInvalid | OidcUnreachable,
      | EnvReading<
          | "HTTP_OIDC_ISSUER"
          | "HTTP_OIDC_CLIENT_ID"
          | "HTTP_OIDC_CLIENT_SECRET"
          | "HTTP_OIDC_REDIRECT_URI",
          "HTTP_OIDC_POST_LOGOUT_REDIRECT_URI"
        >
      | SessionCodec
      | Observers
    > & {
      readonly port: typeof HttpHandler;
    },
    AnyProvider,
  ]
>();

// Every transport option pinned at the call reads none of the four variables:
// a pin replaces a variable, in the type as at run time.
expectTypeOf(
  oidc()({
    issuer: "https://issuer.example/",
    clientId: "bff",
    clientSecret: "s3cret",
    redirectUri: "https://app.example/auth/callback",
    prefix: "/session",
    scope: "openid profile",
    postLogout: "/goodbye",
    principal: identityOf,
  }),
).toEqualTypeOf<
  readonly [
    Provider<
      HttpHandler,
      ConfigInvalid | OidcUnreachable,
      EnvReading<never, "HTTP_OIDC_POST_LOGOUT_REDIRECT_URI"> | SessionCodec | Observers
    > & {
      readonly port: typeof HttpHandler;
    },
    AnyProvider,
  ]
>();

// @ts-expect-error -- Property 'principal' is missing: there is no default for what claims mean
void oidc()({});

const api = defineHttp({
  authenticators: {
    session: sessionAuthenticator<Identity>()({ scopes: ["orders:export"] }),
  },
});

const row = api.HtmxGet("/orders/:id/row", { requires: [{ session: ["orders:export"] }] })({
  inject: {},
  sync: () => (context) => OkAsync(html`${context.principal.tenantId}`),
});

// Positive: the codec composed beside the answerer discharges what it needs.
// Nothing is written here for `Observers` — the starter this sugar imports
// exports it, which is what keeps the set port free to a root.
void HttpModule("BrowserApi")({
  fragments: api.HtmxFragments([row]),
  fragmentsLogin: "/auth/login",
  provides: [row, sessionCodec(), ...oidc()({ principal: identityOf })],
});

// The negative below is built over fragments with NO session scheme, and that
// is the whole point of the second api: `api`'s own `sessionAuthenticator`
// needs `SessionCodec` through `row`, so a root missing the codec refuses
// identically with `oidc()` deleted — a gate that would pass for the wrong
// reason. Here `oidc()` is the only thing that needs it.
const publicApi = defineHttp();

const status = publicApi.HtmxGet("/status")({
  inject: {},
  sync: () => () => OkAsync(html`ok`),
});

// Positive, isolated: nothing but `oidc()` asks for `SessionCodec`, and the
// codec beside it discharges that.
void HttpModule("PublicWithLogin")({
  fragments: publicApi.HtmxFragments([status]),
  provides: [status, sessionCodec(), ...oidc()({ principal: identityOf })],
});

const publicWithLoginNoCodec = HttpModule("PublicWithLoginNoCodec")({
  fragments: publicApi.HtmxFragments([status]),
  provides: [status, ...oidc()({ principal: identityOf })],
});
// @ts-expect-error -- UNSATISFIED DEPENDENCIES: nothing discharges `SessionCodec`, which only `oidc()` needs here
void start(publicWithLoginNoCodec);

// `http()` exports `Observers` too, so a root that imports the oRPC sugar and
// provides `oidc()` beside it discharges the answerer's own need without
// writing an observability line. `httpServer()` exported it and `http()` did
// not, which made that root fail the gate on a port it never named.
const pingContract = oc.router({ ping: oc });

const pingRouter = publicApi.OrpcRouter(pingContract)({
  inject: {},
  sync: () => ({ ping: () => OkAsync("pong") }),
});

void Module("RpcWithLogin")({
  imports: [http()],
  provides: [pingRouter, sessionCodec(), ...oidc()({ principal: identityOf })],
  exports: [HttpRuntime, HttpHandler],
  needs: [Env, Clock],
});

// The insecure-issuer opt-in is a boolean option and nothing else.
void oidc()({ principal: identityOf, allowInsecureIssuer: true });

void oidc()({
  principal: identityOf,
  // @ts-expect-error -- Type 'string' is not assignable to type 'boolean | undefined'
  allowInsecureIssuer: "yes",
});

// Stating `P` leaves the options uninferred, and a pinned value must still
// compile: the variables fall back to optional rather than refusing the pin.
oidc<Identity>()({ issuer: "https://issuer.example/", principal: identityOf });

// `principal` may read injected services, as `jwtAuthenticator`'s does: the
// port joins the answerer's needs.
class TrustedDomains extends Port("TrustedDomains")<ReadonlySet<string>> {}
const [gated] = oidc()({
  inject: { domains: TrustedDomains },
  principal: (claims, { domains }) =>
    typeof claims["email"] === "string" && domains.has(claims["email"].split("@")[1] ?? "")
      ? identityOf(claims)
      : undefined,
});

expectTypeOf(gated).toEqualTypeOf<
  Provider<
    HttpHandler,
    ConfigInvalid | OidcUnreachable,
    | EnvReading<
        | "HTTP_OIDC_ISSUER"
        | "HTTP_OIDC_CLIENT_ID"
        | "HTTP_OIDC_CLIENT_SECRET"
        | "HTTP_OIDC_REDIRECT_URI",
        "HTTP_OIDC_POST_LOGOUT_REDIRECT_URI"
      >
    | SessionCodec
    | Observers
    | TrustedDomains
  > & { readonly port: typeof HttpHandler }
>();

oidc()({
  inject: { domains: TrustedDomains },
  // @ts-expect-error -- `principal` reads only what `inject` names
  principal: (_claims, { domain }) => (domain ? undefined : undefined),
});

// An explicit `P` no longer defaults `D`: it is the first call's, and `inject`
// is still read in the second.
const [explicit] = oidc<Identity>()({
  inject: { domains: TrustedDomains },
  principal: (claims, { domains }) => (domains.size > 0 ? identityOf(claims) : undefined),
});
expectTypeOf(explicit).toEqualTypeOf<typeof gated>();
