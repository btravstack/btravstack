/**
 * The variables `oauthClient()` reads are in its type: unpinned, all three are
 * required at the boot site; pinned, none is read. `Clock` rides beside them,
 * which `start` seeds. A misspelt option is refused
 * at its own key rather than silently ignored.
 *
 * Type-checked by this package's `typecheck` script, never executed.
 */
import type { ConfigInvalid, EnvReading } from "@btravstack/config";
import type { Clock, HealthChecks } from "@btravstack/core";
import { Port, type Module } from "@btravstack/di";
import { expectTypeOf } from "vitest";

import { oauthClient } from "./client.js";
import type { TokenRequest, TokenSource, TokenSourceService } from "./token-source.js";

expectTypeOf(oauthClient()).toEqualTypeOf<
  Module<
    TokenSource | HealthChecks,
    ConfigInvalid,
    EnvReading<"OAUTH_ISSUER" | "OAUTH_CLIENT_ID" | "OAUTH_CLIENT_SECRET", never> | Clock
  >
>();

expectTypeOf(
  oauthClient({
    issuer: "https://issuer.example/",
    clientId: "gateway",
    clientSecret: "from-a-secret-store",
  }),
).toEqualTypeOf<
  Module<TokenSource | HealthChecks, ConfigInvalid, EnvReading<never, never> | Clock>
>();

declare const maybe: string | undefined;
expectTypeOf(oauthClient({ issuer: maybe })).toEqualTypeOf<
  Module<
    TokenSource | HealthChecks,
    ConfigInvalid,
    EnvReading<"OAUTH_CLIENT_ID" | "OAUTH_CLIENT_SECRET", "OAUTH_ISSUER"> | Clock
  >
>();

// @ts-expect-error — `issuerUrl` is not an option; the issuer is `issuer`.
oauthClient({ issuerUrl: "https://issuer.example/" });

const delegated: TokenRequest = {
  audience: "orders",
  onBehalfOf: {
    token: "subject-token",
    tokenType: "urn:ietf:params:oauth:token-type:access_token",
    actor: { token: "actor-token", tokenType: "urn:ietf:params:oauth:token-type:access_token" },
  },
};
expectTypeOf(delegated).toEqualTypeOf<TokenRequest>();

// @ts-expect-error — a subject token always states its RFC 8693 token type.
const untypedSubject: TokenRequest = { audience: "orders", onBehalfOf: { token: "subject" } };

const untypedActor: TokenRequest = {
  audience: "orders",
  onBehalfOf: {
    token: "subject",
    tokenType: "urn:ietf:params:oauth:token-type:access_token",
    // @ts-expect-error — an actor token always states its RFC 8693 token type.
    actor: { token: "actor" },
  },
};

void untypedSubject;
void untypedActor;

expectTypeOf(oauthClient({ variablePrefix: "BACKGROUND_OAUTH" })).toEqualTypeOf<
  Module<
    TokenSource | HealthChecks,
    ConfigInvalid,
    | EnvReading<
        "BACKGROUND_OAUTH_ISSUER" | "BACKGROUND_OAUTH_CLIENT_ID" | "BACKGROUND_OAUTH_CLIENT_SECRET",
        never
      >
    | Clock
  >
>();

expectTypeOf(
  oauthClient({
    variablePrefix: "BACKGROUND_OAUTH",
    issuer: "https://issuer.example/",
    clientId: maybe,
  }),
).toEqualTypeOf<
  Module<
    TokenSource | HealthChecks,
    ConfigInvalid,
    EnvReading<"BACKGROUND_OAUTH_CLIENT_SECRET", "BACKGROUND_OAUTH_CLIENT_ID"> | Clock
  >
>();

declare const optionalPrefix: "BACKGROUND_OAUTH" | undefined;
expectTypeOf(
  oauthClient({ variablePrefix: optionalPrefix, clientId: "client", clientSecret: "secret" }),
).toEqualTypeOf<
  Module<
    TokenSource | HealthChecks,
    ConfigInvalid,
    EnvReading<"BACKGROUND_OAUTH_ISSUER" | "OAUTH_ISSUER", never> | Clock
  >
>();

class BackgroundTokens extends Port("TypeBackgroundTokens")<TokenSourceService> {}
expectTypeOf(
  oauthClient({ port: BackgroundTokens, variablePrefix: "BACKGROUND_OAUTH" }),
).toEqualTypeOf<
  Module<
    BackgroundTokens | HealthChecks,
    ConfigInvalid,
    | EnvReading<
        "BACKGROUND_OAUTH_ISSUER" | "BACKGROUND_OAUTH_CLIENT_ID" | "BACKGROUND_OAUTH_CLIENT_SECRET",
        never
      >
    | Clock
  >
>();
