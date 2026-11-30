import { createHash } from "node:crypto";

import {
  Config,
  Env,
  cleartext,
  cleartextRefused,
  type ConfigInvalid,
  type EnvReading,
  type MaybePinned,
  type OptionsAs,
  type Unpinned,
} from "@btravstack/config";
import {
  HealthCheckFailed,
  HealthChecks,
  Observers,
  noObserverMember,
  observed,
  Clock,
  type ClockService,
  type Operation,
  type Settle,
} from "@btravstack/core";
import { Module, Port, Provider, type PortClassOf } from "@btravstack/di";
import {
  ClientSecretBasic,
  ResponseBodyError,
  WWWAuthenticateChallengeError,
  allowInsecureRequests,
  clientCredentialsGrant,
  customFetch,
  discovery,
  genericGrantRequest,
  type Configuration,
  type CustomFetch,
} from "openid-client";
import { ErrAsync, OkAsync, fromPromise, type AsyncResult, type FailureView } from "unthrown";

import {
  TokenIssuerUnavailable,
  TokenRefused,
  TokenSource,
  type AccessToken,
  type TokenRequest,
  type TokenSourceService,
} from "./token-source.js";

/** What {@link oauthClient} is handed. Each of the first three pins the variable named beside it. */
export type OAuthClientOptions = {
  /** Pins `OAUTH_ISSUER` — the authorization server, as its discovery document names itself. */
  readonly issuer?: string | undefined;
  /** Pins `OAUTH_CLIENT_ID`. */
  readonly clientId?: string | undefined;
  /** Pins `OAUTH_CLIENT_SECRET`. A deployment sets the variable, from a Secret. */
  readonly clientSecret?: string | undefined;
  /** Target port for an independently configured source. Default {@link TokenSource}. */
  readonly port?: PortClassOf<string, TokenSourceService>;
  /** Prefix for issuer and client credential variables. Default `OAUTH`. */
  readonly variablePrefix?: string | undefined;
  /**
   * Talk to an `http:` issuer that is NOT on a loopback host. Default `false`,
   * and a `ConfigInvalid` at boot without it: the client secret and every
   * token cross the wire in the open. An option rather than a variable,
   * because its silent change is a security regression.
   */
  readonly allowInsecureIssuer?: boolean;
  /** Application-owned fetch boundary, used for both discovery and token requests. */
  readonly fetch?: typeof fetch;
};

/**
 * How long before its stated expiry a token stops being handed out: it must
 * outlive the request it rides, through the callee's queue and a clock that
 * disagrees with this one. Capped at half a lifetime, so a short-lived token
 * is still reused.
 */
const SKEW_MS = 60_000;
const CACHE_CAPACITY = 1024;

type Observer = (operation: Operation) => Settle;
type TokenError = TokenRefused | TokenIssuerUnavailable;

type Settings = {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly insecure: boolean;
};

type Fetches = {
  readonly source: TokenSourceService;
  readonly health: () => AsyncResult<void, HealthCheckFailed>;
};

/** The source and its health, built once, so the check reads the same fetches the callers make. */
class TokenFetches extends Port("OAuthTokenFetches")<Fetches> {}

const fetching = (request: TokenRequest): Operation => ({
  component: "oauth-client",
  name: "token",
  attributes: { operation: "token", "btravstack.oauth.audience": request.audience },
  details: { "btravstack.oauth.scope": request.scope ?? "" },
});

/**
 * What the issuer said no with, when the answer was a refusal rather than an
 * outage. A challenge is RFC 6749 §5.2's `401` for a rejected client, which
 * is `invalid_client` by definition.
 */
const refusalOf = (cause: unknown) =>
  cause instanceof WWWAuthenticateChallengeError
    ? { error: "invalid_client", description: undefined }
    : cause instanceof ResponseBodyError && cause.status < 500
      ? { error: cause.error, description: cause.error_description }
      : undefined;

const reasonOf = (audience: string, failure: FailureView<TokenError, unknown>): string =>
  failure.tag === "Err" && failure.error._tag === "TokenRefused"
    ? `${audience}: refused (${failure.error.error})`
    : `${audience}: the issuer could not be asked`;

const tokenFetches = (
  settings: Settings,
  observers: readonly Observer[],
  clock: ClockService,
  transport: typeof fetch | undefined,
): Fetches => {
  const fetch: CustomFetch | undefined =
    transport === undefined
      ? undefined
      : (url, { body, ...options }) =>
          transport(url, { ...options, ...(body === undefined ? {} : { body }) });
  let configuration: AsyncResult<Configuration, TokenIssuerUnavailable> | undefined;
  // A token is reused while less than `reuseMs` has passed since it was asked for.
  const cached = new Map<
    string,
    { readonly token: AccessToken; readonly asked: Temporal.Instant; readonly reuseMs: number }
  >();
  const inFlight = new Map<string, AsyncResult<AccessToken, TokenError>>();
  const failing = new Map<string, string>();
  const latestFetch = new Map<string, symbol>();

  const discover = (): AsyncResult<Configuration, TokenIssuerUnavailable> => {
    // Inside the promise: a pinned value skips validation, and `new URL` or
    // `ClientSecretBasic("")` throws synchronously, past `fromPromise`.
    configuration ??= fromPromise(
      Promise.resolve().then(() =>
        discovery(
          new URL(settings.issuer),
          settings.clientId,
          undefined,
          ClientSecretBasic(settings.clientSecret),
          {
            execute: settings.insecure ? [allowInsecureRequests] : [],
            ...(fetch === undefined ? {} : { [customFetch]: fetch }),
          },
        ),
      ),
      (cause) => new TokenIssuerUnavailable({ issuer: settings.issuer, cause }),
    )
      .map((config) => {
        // The `execute` option does not reach the configuration it answers.
        if (settings.insecure) allowInsecureRequests(config);
        if (fetch !== undefined) config[customFetch] = fetch;
        return config;
      })
      .tapFailure(() => {
        configuration = undefined;
      });
    return configuration;
  };

  const grant = (request: TokenRequest, config: Configuration) =>
    fromPromise(
      request.onBehalfOf === undefined
        ? clientCredentialsGrant(config, {
            audience: request.audience,
            ...(request.scope === undefined ? {} : { scope: request.scope }),
          })
        : genericGrantRequest(config, "urn:ietf:params:oauth:grant-type:token-exchange", {
            audience: request.audience,
            ...(request.scope === undefined ? {} : { scope: request.scope }),
            subject_token: request.onBehalfOf.token,
            subject_token_type: request.onBehalfOf.tokenType,
            requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
            ...(request.onBehalfOf.actor === undefined
              ? {}
              : {
                  actor_token: request.onBehalfOf.actor.token,
                  actor_token_type: request.onBehalfOf.actor.tokenType,
                }),
          }),
      (cause): TokenError => {
        const refusal = refusalOf(cause);
        return refusal === undefined
          ? new TokenIssuerUnavailable({ issuer: settings.issuer, cause })
          : new TokenRefused({ audience: request.audience, ...refusal });
      },
    );

  const fetchToken = (key: string, request: TokenRequest): AsyncResult<AccessToken, TokenError> => {
    const asked = clock.now();
    const healthKey = JSON.stringify([request.audience, request.scope ?? null]);
    const generation = Symbol();
    latestFetch.set(healthKey, generation);
    const fetched = observed(observers, fetching(request), () =>
      discover().flatMap((config) => grant(request, config)),
    )
      .map((response) => {
        const lifetimeMs = (response.expires_in ?? 0) * 1_000;
        return {
          token: { bearer: response.access_token },
          asked,
          reuseMs: lifetimeMs - Math.min(SKEW_MS, lifetimeMs / 2),
        };
      })
      .tap((entry) => {
        inFlight.delete(key);
        if (latestFetch.get(healthKey) === generation) {
          latestFetch.delete(healthKey);
          failing.delete(healthKey);
        }
        cached.set(key, entry);
        if (cached.size > CACHE_CAPACITY) cached.delete(cached.keys().next().value!);
      })
      .tapFailure((failure) => {
        inFlight.delete(key);
        if (latestFetch.get(healthKey) === generation) {
          latestFetch.delete(healthKey);
          failing.set(healthKey, reasonOf(request.audience, failure));
        }
      })
      .map((entry) => entry.token);
    inFlight.set(key, fetched);
    return fetched;
  };

  return {
    source: {
      token: (input) => {
        const { audience, scope, onBehalfOf } = input;
        const actor = onBehalfOf?.actor;
        const request: TokenRequest = {
          audience,
          ...(scope === undefined ? {} : { scope }),
          ...(onBehalfOf === undefined
            ? {}
            : {
                onBehalfOf: {
                  token: onBehalfOf.token,
                  tokenType: onBehalfOf.tokenType,
                  ...(actor === undefined
                    ? {}
                    : { actor: { token: actor.token, tokenType: actor.tokenType } }),
                },
              }),
        };
        const key = createHash("sha256")
          .update(
            JSON.stringify([
              request.audience,
              request.scope ?? null,
              request.onBehalfOf?.token ?? null,
              request.onBehalfOf?.tokenType ?? null,
              request.onBehalfOf?.actor?.token ?? null,
              request.onBehalfOf?.actor?.tokenType ?? null,
            ]),
          )
          .digest("hex");
        const hit = cached.get(key);
        if (hit !== undefined && clock.now().since(hit.asked).total("milliseconds") < hit.reuseMs)
          return OkAsync(hit.token);
        cached.delete(key);
        return inFlight.get(key) ?? fetchToken(key, request);
      },
    },
    health: () =>
      failing.size === 0
        ? OkAsync()
        : ErrAsync(new HealthCheckFailed({ reason: [...failing.values()].join("; ") })),
  };
};

/**
 * `TokenSource` over an OAuth 2.0 authorization server: client credentials
 * for the service itself, or RFC 8693 token exchange for a subject.
 *
 * ```ts
 * Module("Gateway")({ imports: [oauthClient()], provides: [ordersClient] });
 * ```
 *
 * - **Configured from `OAUTH_ISSUER`, `OAUTH_CLIENT_ID` and
 *   `OAUTH_CLIENT_SECRET`**, each pinned by its option, validated as the graph
 *   is built. `variablePrefix` replaces `OAUTH` for all three variables,
 *   allowing a private module to use a separate client identity. A cleartext issuer off loopback is a `ConfigInvalid` unless
 *   `allowInsecureIssuer` is pinned.
 * - **Discovery is lazy**: the first token asks for the issuer's metadata, and
 *   a failed discovery is asked again by the next. An authorization server
 *   down at deploy fails the calls that need a token, not the boot.
 * - **A token is kept per audience, scope and subject/actor credentials** until a minute before it
 *   expires (half its lifetime, if that is shorter), and callers asking for
 *   the same one while it is being fetched share that one request. A failure
 *   is never kept. The source keeps at most 1024 tokens, evicting the oldest
 *   insertion at capacity and removing stale entries when accessed.
 *   The complete request is snapshotted at entry, so caller mutation cannot
 *   change the credential or grant associated with its cache key.
 * - **Every fetch is reported to `Observers`** (`component: "oauth-client"`);
 *   a token served from memory reports nothing.
 * - **It contributes the `oauth-client` health check**, failing while the
 *   newest-started fetch of any audience/scope pair failed — a rotated secret and an unreachable
 *   issuer both show there, where a reachability probe would see only the
 *   second.
 */
export const oauthClient = <const O extends OAuthClientOptions = Record<never, never>>(
  // `{}` only when the argument is omitted, which is when `O` is `{}` too.
  options: O & OptionsAs<O, OAuthClientOptions> = {} as never,
): Module<
  InstanceType<SourcePort<O>> | HealthChecks,
  ConfigInvalid,
  | EnvReading<
      | Unpinned<O, "issuer", `${PrefixOf<O>}_ISSUER`>
      | Unpinned<O, "clientId", `${PrefixOf<O>}_CLIENT_ID`>
      | Unpinned<O, "clientSecret", `${PrefixOf<O>}_CLIENT_SECRET`>,
      | MaybePinned<O, "issuer", `${PrefixOf<O>}_ISSUER`>
      | MaybePinned<O, "clientId", `${PrefixOf<O>}_CLIENT_ID`>
      | MaybePinned<O, "clientSecret", `${PrefixOf<O>}_CLIENT_SECRET`>
    >
  | Clock
> => {
  const sourcePort = options.port ?? TokenSource;
  const fetchesPort =
    sourcePort.portId === TokenSource.portId ? TokenFetches : fetchesPortFor(sourcePort);
  const prefix = (options.variablePrefix ?? "OAUTH") as PrefixOf<O>;
  const schema = Config.object({
    issuer: Config.pinned(options.issuer, Config.url(`${prefix}_ISSUER`)),
    clientId: Config.pinned(options.clientId, Config.string(`${prefix}_CLIENT_ID`)),
    clientSecret: Config.pinned(options.clientSecret, Config.string(`${prefix}_CLIENT_SECRET`)),
  });

  const fetches = Provider(fetchesPort)({
    inject: { env: Env, observers: Observers, clock: Clock },
    make: ({ env, observers, clock }): AsyncResult<Fetches, ConfigInvalid> =>
      Config.parse(
        "OAuthClient",
        schema,
      )(env).flatMap((bound): AsyncResult<Fetches, ConfigInvalid> => {
        const insecure = cleartext(bound.issuer, options.allowInsecureIssuer ?? false);
        return insecure === "refused"
          ? ErrAsync(
              cleartextRefused({
                port: "OAuthClient",
                variable: `${prefix}_ISSUER`,
                option: "allowInsecureIssuer",
                on: "oauthClient()",
                what: "it sends the client secret and every token in the open",
              }),
            )
          : OkAsync(tokenFetches({ ...bound, insecure }, observers, clock, options.fetch));
      }),
  });

  // Cast for the needs alone: over generic options the schema's own needs type
  // cannot resolve, so the annotation states the three variables and the clock.
  return Module("OAuthClient")({
    needs: [Env, Clock],
    provides: [
      noObserverMember,
      fetches,
      Provider(sourcePort)({
        inject: { fetches: fetchesPort },
        sync: ({ fetches: built }) => built.source,
      }),
      Provider.member(HealthChecks)({
        inject: { fetches: fetchesPort },
        sync: ({ fetches: built }) => ({
          name: fetchesPort === TokenFetches ? "oauth-client" : `oauth-client:${sourcePort.portId}`,
          check: built.health,
        }),
      }),
    ],
    exports: [sourcePort, HealthChecks],
  }) as never;
};

/** The selected environment namespace, including the default when a prefix may be absent. */
type PrefixOf<O> = O extends unknown
  ? "variablePrefix" extends keyof O
    ? | (NonNullable<O["variablePrefix"]> & string)
      | (Record<never, never> extends Pick<O, "variablePrefix">
          ? "OAUTH"
          : undefined extends O["variablePrefix"]
            ? "OAUTH"
            : never)
    : "OAUTH"
  : never;

type SourcePort<O> = O extends {
  readonly port: infer P extends PortClassOf<string, TokenSourceService>;
}
  ? P
  : O extends { readonly port?: infer P }
    ? Extract<P, PortClassOf<string, TokenSourceService>> | typeof TokenSource
    : typeof TokenSource;

const fetchesPorts = new Map<string, PortClassOf<string, Fetches>>();

function fetchesPortFor(
  source: PortClassOf<string, TokenSourceService>,
): PortClassOf<string, Fetches> {
  const existing = fetchesPorts.get(source.portId);
  if (existing !== undefined) return existing;
  class SourceFetches extends Port(`OAuthTokenFetches:${source.portId}`)<Fetches> {}
  fetchesPorts.set(source.portId, SourceFetches);
  return SourceFetches;
}
