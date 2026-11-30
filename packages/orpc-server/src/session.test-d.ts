// The type half of the session codec: the cookie carries the APPLICATION's own
// principal, the provider binds its keys from the environment, and `seal` is
// handed a session without a lifetime — which is what stops a caller minting one
// that outlives the policy. Each `@ts-expect-error` is an assertion.
import type { ConfigInvalid, EnvReading } from "@btravstack/config";
import { start, type Clock } from "@btravstack/core";
import type { Provider } from "@btravstack/di";
import { html } from "@btravstack/htmx-server";
import type { Authenticator } from "@btravstack/http-server";
import {
  SessionCodec,
  sessionAuthenticator,
  sessionCodec,
  type SessionCodecPins,
  type Session,
  type SessionCodecService,
} from "@btravstack/http-server/session";
import { defineHttp } from "@btravstack/orpc-server";
import { HttpModule } from "@btravstack/orpc-server";
import { OkAsync, type AsyncResult } from "unthrown";
import { expectTypeOf } from "vitest";

type Identity = { readonly tenantId: string; readonly userId: string };

expectTypeOf<Session<Identity>["principal"]>().toEqualTypeOf<Identity>();

// Nothing pinned: the keys arrive from `HTTP_SESSION_KEYS`, so the provider
// needs `Env` and reports `ConfigInvalid`; it reads the time from the `Clock`
// `start` seeds.
expectTypeOf(sessionCodec()).toEqualTypeOf<
  Provider<SessionCodec, ConfigInvalid, EnvReading<"HTTP_SESSION_KEYS", never> | Clock> & {
    readonly port: typeof SessionCodec;
  }
>();

expectTypeOf(sessionCodec({ keys: ["k"], ttlSec: 60 })).toEqualTypeOf<
  Provider<SessionCodec, ConfigInvalid, EnvReading<never, never> | Clock> & {
    readonly port: typeof SessionCodec;
  }
>();

declare const codec: SessionCodecService;

// Positive: a principal, with and without the provider's session id.
void codec.seal({ principal: { userId: "u-1" } });
void codec.seal({ principal: { userId: "u-1" }, sid: "s-1" });

void codec.seal({
  principal: { userId: "u-1" },
  // @ts-expect-error -- Object literal may only specify known properties, and 'exp' does not exist
  exp: 1,
});

// The transient: flow state is strings, and its lifetime is the codec's — there
// is no `iat`/`exp` to pass and nothing but a string to put in it.
void codec.transient.seal({ verifier: "v-1", returnTo: "/orders" });

void codec.transient.seal({
  verifier: "v-1",
  // @ts-expect-error -- Type 'number' is not assignable to type 'string'
  attempt: 1,
});

expectTypeOf(codec.transient.unseal).returns.toEqualTypeOf<
  AsyncResult<Readonly<Record<string, string>> | undefined, never>
>();

// There is no `cookie` knob: the scheme reads `SESSION_COOKIE` and `oidc()`
// seals it, and two options that must agree is the shape where they do not.
sessionAuthenticator<Identity>()({
  // @ts-expect-error -- Object literal may only specify known properties, and 'cookie' does not exist
  cookie: "sid",
});

// The scheme: its needs channel is the CODEC's port, so a root composing it
// without `sessionCodec()` is di's own unmet need, and `Env`, for the issuer
// whose sessions it accepts — which is also why it can fail with
// `ConfigInvalid`. Its vocabulary is inferred from `scopes`, exactly as
// `jwtAuthenticator`'s is.
const browserAuth = sessionAuthenticator<Identity>()();

expectTypeOf(browserAuth).toEqualTypeOf<
  Authenticator<
    Identity,
    never,
    SessionCodec | EnvReading<"HTTP_OIDC_ISSUER" | "HTTP_OIDC_CLIENT_ID", never>,
    ConfigInvalid
  >
>();

const scopedAuth = sessionAuthenticator<Identity>()({
  scopes: ["orders:export"],
  principal: (session) => session.principal as Identity,
});

expectTypeOf(scopedAuth).toEqualTypeOf<
  Authenticator<
    Identity,
    "orders:export",
    SessionCodec | EnvReading<"HTTP_OIDC_ISSUER" | "HTTP_OIDC_CLIENT_ID", never>,
    ConfigInvalid
  >
>();

const api = defineHttp({ authenticators: { session: scopedAuth } });

const exports = api.HtmxGet("/exports", { requires: [{ session: ["orders:export"] }] })({
  inject: {},
  sync: () => (context) => OkAsync(html`${context.principal.userId}`),
});

// Positive: the codec composed beside the scheme discharges it.
void HttpModule("SessionRoot")({
  fragments: api.HtmxFragments([exports]),
  provides: [exports, sessionCodec()],
});

const sessionRootWithoutCodec = HttpModule("SessionRootWithoutCodec")({
  fragments: api.HtmxFragments([exports]),
  provides: [exports],
});
// @ts-expect-error -- UNSATISFIED DEPENDENCIES: nothing discharges `SessionCodec`
void start(sessionRootWithoutCodec);

// Negative: a scope outside the vocabulary, refused at the route's own mint.
api.HtmxGet("/admin", {
  // @ts-expect-error -- UNGRANTABLE SCOPE: "orders:admin" is not one `session` can grant
  requires: [{ session: ["orders:admin"] }],
})({ inject: {}, sync: () => () => OkAsync(html`admin`) });

// An annotated pins value is read as written: its `keys` may be set, so the
// variable is optional rather than required.
const annotated: SessionCodecPins = { keys: ["k"] };

expectTypeOf(sessionCodec(annotated)).toEqualTypeOf<
  Provider<SessionCodec, ConfigInvalid, EnvReading<never, "HTTP_SESSION_KEYS"> | Clock> & {
    readonly port: typeof SessionCodec;
  }
>();
