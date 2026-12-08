# @btravstack/http-server

## 0.64.1

### Patch Changes

- @btravstack/config@0.64.1
  - @btravstack/contract@0.64.1
  - @btravstack/core@0.64.1
  - @btravstack/di@0.64.1

## 0.64.0

### Patch Changes

- @btravstack/config@0.64.0
  - @btravstack/contract@0.64.0
  - @btravstack/core@0.64.0
  - @btravstack/di@0.64.0

## 0.63.0

### Minor Changes

- 5e4ac4f: Time is the native `Temporal` API, and the clock and the id generator are
  ports `start` seeds. Breaking.

  - **Node `>=26.1` for every package.** btravstack reads the native `Temporal`
    global and mints ids with `crypto.randomUUIDv7`, which Node 26.0.0 lacks;
    Node 22 and 24 are no longer supported. `@btravstack/http-server` no longer
    refuses a keep-alive timeout buffer on an older Node.
  - **Consumers compile with TypeScript `>=6.0` and a `lib` including `esnext`
    (or `esnext.temporal`).** TypeScript 6.0 is the first line declaring
    `Temporal`'s types, and only with that `lib`; on an older one, under
    `skipLibCheck`, `ClockService.now` degrades silently instead of failing.
  - **`@btravstack/core`: `Clock` and `IdGenerator` are ports `start` seeds.**
    `Clock` is a port over `ClockService`, whose `now()` returns a
    `Temporal.Instant`; `IdGenerator` is a port over `() => string`. `start`
    seeds both from its `clock` option (default `systemClock`) and its new `ids`
    option (default `systemIds`, a UUIDv7 per call), so the drain, every
    provider and every unit fork read the same instances, and `StartGate` counts
    both as supplied. A module that provides either itself — directly or through
    an import — is refused before any provider is built, with a defect naming
    the option to use.
  - **The port ids `Clock` and `IdGenerator` are now core's.** An application
    port declared as `Port("Clock")` or `Port("IdGenerator")` is refused by
    `start` like any other provider of those ports: replace it with core's port,
    or rename it.
  - **`Clock` is now the port, not the service type.** Annotate your own clocks
    as `ClockService` (`const clock: ClockService = …`).
  - **`@btravstack/testing`: `createFakeClock(start?)` takes a
    `Temporal.Instant`** and moves in nanoseconds; passed to `start` or `boot`,
    it ages everything that injects `Clock`.
  - **The `clock` option is gone** from `memoryCache`, `memoryCacheProvider`,
    `kmsKeys`, `oauthClient`, `oidcTokens`, `outbox` and `outboxRuntime`: each
    injects `Clock` instead, and `memoryCache()` and `memoryCacheProvider()` now
    take no argument at all. Pass the clock to `start` or `boot`, or provide
    `Clock` in a bare `Module.scoped` graph. The framework-free entry points
    keep an explicit clock: `memoryCacheBackend`, `memoryOutboxStore` and
    `createOidcTokens`.
  - **A root with an explicit `needs` list adds `Clock`** when it composes
    `memoryCache`, `oauthClient`, `kmsKeys`, `outbox`, `outboxRuntime`,
    `oidcTokens` or `sessionCodec`; a root with no `needs` line infers it.
  - **`@btravstack/http-server`: `sessionCodec()` injects `Clock`**, so a
    session cookie's `iat` and `exp` follow a fake clock passed to `start`.
  - **`@btravstack/outbox` no longer peers on `temporal-polyfill`**; its
    instants are the native `Temporal.Instant`. No package imports the
    polyfill; it remains only as `@prisma/orm-postgres`'s own required peer.

### Patch Changes

- Updated dependencies [5e4ac4f]
  - @btravstack/config@0.63.0
  - @btravstack/contract@0.63.0
  - @btravstack/core@0.63.0
  - @btravstack/di@0.63.0

## 0.62.1

### Patch Changes

- cb68f57: Fixes from an audit of the whole repository.

  - `@btravstack/cache`: the Redis adapter answers `CacheUnavailable` at once
    while it reconnects. node-redis queued those commands until the server
    returned, so an outage hung every request reading through the cache and
    `getOrSet` never reached its loader.
  - `@btravstack/orpc-server`: a protected procedure authenticates before it
    validates its input. An anonymous caller sending a malformed body was
    answered `400` with the schema's issues instead of `401`.
  - `@btravstack/core`: a runtime whose `drain` defects is still stopped, its
    open units are aborted, and the lifecycle no longer emits `startFailed` for
    an application that had been serving.
  - `@btravstack/http-server`: `returnTo` reads its second character past the
    tab, line feed and carriage return a URL parser drops, so `/\t/evil.example`
    falls back to `/`.
  - `@btravstack/contract`: `pageRequestOf` with a `maxLimit` under `20` and no
    `defaultLimit` serves the ceiling instead of refusing every request that
    names no limit.
  - `@btravstack/testing`: `bootFixture` stops every application it booted
    before it rethrows the first shutdown defect.
  - `@btravstack/core`: a stop or drain deadline fires even when nothing else
    holds the event loop. A finaliser awaiting a promise nobody resolves let the
    process end with Node's exit `13` and no exit report; it now reports
    `abandonedAt: "stop"` and exits `2`.
  - `@btravstack/core`: `stop()` asked for while the graph is still building
    gives the build `stopTimeoutMs` to reach `serving`, then abandons it and
    reports `abandonedAt: "build"`. With `signals: false` nothing could end a
    build that never completed.
  - `@btravstack/core`: a health check that throws is reported on `/healthz`
    with a fixed reason, never the thrown text.
  - `@btravstack/prisma`, `mailer`, `outbox`, `temporal-client`, `storage`:
    health checks no longer put a driver's message, a tenant id or a service
    address on `/healthz`. Each reason is a fixed sentence, and the detail is
    reported to `Observers` as the component's `health` error.
  - `@btravstack/config`, `observability`: a `ConfigInvalid` issue for an
    integer, a port, a flag or `LOG_LEVEL` names the variable and the rule and
    never quotes the value, so a secret pasted into the wrong variable is not
    printed at boot.
  - `@btravstack/observability`: `otel()` keeps its instruments per meter, so
    an operation observed before the SDK started no longer silences that
    component's metrics for the life of the process.
  - `@btravstack/entity`: a value reaching an entity through a `z.unknown()` or
    `z.any()` position is stored as a frozen copy. It was frozen in place, so the
    object the caller passed became read-only, its nested objects with it, and
    its `undefined` keys were deleted. The field is now a copy rather than the
    object passed in, and an `update` that leaves it alone keeps the same copy.
  - `@btravstack/http-server`: a refresh the issuer never answered (an
    unreachable or timed-out token endpoint) no longer deletes the stored OIDC
    session; that call answers `Unauthenticated` and the next one retries. A
    refused or unusable refresh still invalidates it.
  - `@btravstack/http-server`: a token-store outage in a token-aware
    `sessionAuthenticator` answers `503` (`AuthenticatorUnavailable`) instead of
    reading as an anonymous caller.
  - `@btravstack/http-server`: `HttpAuthenticator()` accepts `cookie: true`, so
    a hand-written cookie-reading scheme turns the `csrf` default on the way
    `sessionAuthenticator` does.

  Node 26 is the development default. Published `engines` floors are unchanged.
  The deploy guide's image is `node:26-slim`, which installs Corepack itself:
  Node 25 and later no longer bundle it, and Temporal's native bridge ships no
  musl build.

- Updated dependencies [cb68f57]
  - @btravstack/core@0.62.1
  - @btravstack/contract@0.62.1
  - @btravstack/config@0.62.1
  - @btravstack/di@0.62.1

## 0.62.0

### Patch Changes

- @btravstack/config@0.62.0
  - @btravstack/contract@0.62.0
  - @btravstack/core@0.62.0
  - @btravstack/di@0.62.0

## 0.61.0

### Patch Changes

- @btravstack/config@0.61.0
  - @btravstack/contract@0.61.0
  - @btravstack/core@0.61.0
  - @btravstack/di@0.61.0

## 0.60.0

### Minor Changes

- f2317a3: Let an OIDC login context derive its redirect URI and post-logout redirect URI
  from the validated context and injected services, so one `oidc()` serves an
  application whose hosts each register their own redirect URI. Derived URIs are
  validated before the provider redirect, bound into the protected transaction,
  used for the authorization request and the code exchange, and checked against
  the host and path the callback arrives on. Logout returns to the post-logout URI
  the session was admitted with. The static redirect URI is not read when the
  context derives one; existing integrations keep their behavior.

### Patch Changes

- @btravstack/config@0.60.0
  - @btravstack/contract@0.60.0
  - @btravstack/core@0.60.0
  - @btravstack/di@0.60.0

## 0.59.0

### Minor Changes

- e5da1f6: Bind validated application login context to the protected OIDC transaction and
  pass it to principal admission before creating a session or retaining tokens.
  Allow applications to derive explicitly allowlisted provider authorization
  parameters while preserving the starter's protocol protections. Existing login
  integrations keep their behavior when no login context is configured.

### Patch Changes

- @btravstack/config@0.59.0
  - @btravstack/contract@0.59.0
  - @btravstack/core@0.59.0
  - @btravstack/di@0.59.0

## 0.58.0

### Patch Changes

- @btravstack/config@0.58.0
  - @btravstack/contract@0.58.0
  - @btravstack/core@0.58.0
  - @btravstack/di@0.58.0

## 0.57.0

### Patch Changes

- @btravstack/config@0.57.0
  - @btravstack/contract@0.57.0
  - @btravstack/core@0.57.0
  - @btravstack/di@0.57.0

## 0.56.1

### Patch Changes

- @btravstack/config@0.56.1
  - @btravstack/contract@0.56.1
  - @btravstack/core@0.56.1
  - @btravstack/di@0.56.1

## 0.56.0

### Minor Changes

- 88338ac: Expose independent keepalive, keepalive buffer and socket inactivity budgets
  with validated deployment configuration. Preserve request receive deadlines,
  stream progress, cancellation and graceful shutdown. Share one response lifecycle
  listener so streamed adapters can coexist with ordinary application close listeners
  without exceeding the default listener budget.

### Patch Changes

- Updated dependencies [88338ac]
  - @btravstack/core@0.56.0
  - @btravstack/config@0.56.0
  - @btravstack/contract@0.56.0
  - @btravstack/di@0.56.0

## 0.55.1

### Patch Changes

- 152f99d: Refuse a JWT whose `kid` and `alg` select no published key (`ERR_JWKS_NO_MATCHING_KEY`,
  `ERR_JWKS_MULTIPLE_MATCHING_KEYS`) instead of treating it as an issuer outage.
  `jwtVerifier()` now answers `CredentialRefused` rather than `AuthenticatorUnavailable`,
  and neither `jwtVerifier()` nor `jwtAuthenticator()` settles an `error` observation for
  it, since the token's sender controls its header. A key set that cannot be fetched or
  parsed, or that publishes the key the token selects (by `kid`, `kty` and `alg`) with metadata no verification can use
  (`key_ops`, `use`, `ext`), remains `AuthenticatorUnavailable` and observed
  (`reason: "key_unusable"` for the latter).

  `jose` refetches the key set for an unknown `kid` only when its cached copy is older
  than its 30-second cooldown. Within that window a token signed with a newly published
  key is refused without a fetch, and verifies on a later attempt.

- @btravstack/config@0.55.1
  - @btravstack/contract@0.55.1
  - @btravstack/core@0.55.1
  - @btravstack/di@0.55.1

## 0.55.0

### Minor Changes

- 3acdfa5: Expose `JwtVerifier` and `jwtVerifier()` on `/jwt` for signed-evidence checks
  with an explicit expected audience per call and deployment-owned issuer trust.
  Reuse JWT authentication's verification implementation (key-set caching,
  signature allowlist and required claim checks) without registering another HTTP
  authentication scheme; each verifier caches its own issuer's keys. Refused
  evidence and unavailable issuer keys have separate typed error channels;
  credentials are not recorded in observations.

### Patch Changes

- Updated dependencies [3acdfa5]
  - @btravstack/core@0.55.0
  - @btravstack/config@0.55.0
  - @btravstack/contract@0.55.0
  - @btravstack/di@0.55.0

## 0.54.0

### Minor Changes

- bd3bbb2: Support RP-initiated OIDC logout with a provider-registered return URI through
  `postLogoutRedirectUri` or `<prefix>_POST_LOGOUT_REDIRECT_URI`. Retain the ID-token
  hint in protected server-side storage and retrieve it while atomically revoking
  credentials, preserving refresh/logout serialization and issuer/client isolation.

  Custom `OidcTokensService` implementations must provide the new atomic `logout`
  operation. Storage adapters that explicitly serialize token fields must retain
  the optional `idToken` field. Existing sessions without that field and deployments
  without a return URI keep parameterless provider logout; `postLogout` remains the
  fallback when discovery advertises no end-session endpoint.

### Patch Changes

- @btravstack/config@0.54.0
  - @btravstack/contract@0.54.0
  - @btravstack/core@0.54.0
  - @btravstack/di@0.54.0

## 0.53.0

### Patch Changes

- @btravstack/config@0.53.0
  - @btravstack/contract@0.53.0
  - @btravstack/core@0.53.0
  - @btravstack/di@0.53.0

## 0.52.0

### Patch Changes

- @btravstack/config@0.52.0
  - @btravstack/contract@0.52.0
  - @btravstack/core@0.52.0
  - @btravstack/di@0.52.0

## 0.51.0

### Patch Changes

- @btravstack/config@0.51.0
  - @btravstack/contract@0.51.0
  - @btravstack/core@0.51.0
  - @btravstack/di@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [777ca82]
  - @btravstack/contract@0.50.0
  - @btravstack/config@0.50.0
  - @btravstack/core@0.50.0
  - @btravstack/di@0.50.0

## 0.49.0

### Patch Changes

- @btravstack/config@0.49.0
  - @btravstack/contract@0.49.0
  - @btravstack/core@0.49.0
  - @btravstack/di@0.49.0

## 0.48.1

### Patch Changes

- @btravstack/config@0.48.1
  - @btravstack/contract@0.48.1
  - @btravstack/core@0.48.1
  - @btravstack/di@0.48.1

## 0.48.0

### Minor Changes

- d24f983: Expose immutable HTTP request metadata to request-scoped providers and retain the native request, unit host and cancellation signal in typed oRPC controller contexts. Seed the same metadata for RPC, OpenAPI, htmx, GraphQL and MCP request units.

### Patch Changes

- @btravstack/config@0.48.0
  - @btravstack/contract@0.48.0
  - @btravstack/core@0.48.0
  - @btravstack/di@0.48.0

## 0.47.0

### Patch Changes

- @btravstack/config@0.47.0
  - @btravstack/contract@0.47.0
  - @btravstack/core@0.47.0
  - @btravstack/di@0.47.0

## 0.46.0

### Minor Changes

- 4d91402: Model authentication dependency outages as AuthenticatorUnavailable and answer 503 across HTTP answerers. Add openApiDocumentRoute to publish a supplied OpenAPI document at an exact public path.

### Patch Changes

- Updated dependencies [660e817]
  - @btravstack/core@0.46.0
  - @btravstack/config@0.46.0
  - @btravstack/contract@0.46.0
  - @btravstack/di@0.46.0

## 0.45.1

### Patch Changes

- @btravstack/config@0.45.1
  - @btravstack/contract@0.45.1
  - @btravstack/core@0.45.1
  - @btravstack/di@0.45.1

## 0.45.0

### Patch Changes

- @btravstack/config@0.45.0
  - @btravstack/contract@0.45.0
  - @btravstack/core@0.45.0
  - @btravstack/di@0.45.0

## 0.44.1

### Patch Changes

- @btravstack/config@0.44.1
  - @btravstack/contract@0.44.1
  - @btravstack/core@0.44.1
  - @btravstack/di@0.44.1

## 0.44.0

### Minor Changes

- 5dcf450: Add opt-in server-side OIDC token retention for delegated API calls. A shared
  application-supplied store serializes refresh rotation and logout across replicas;
  session cookies carry only an opaque reference alongside the principal. Expose the
  same capability to framework adapters without an HTTP listener.
- 0fcf5fa: **Breaking: `AuthenticatorService` takes the request's query as a second argument.** An authenticator written as `(headers) => …` keeps compiling and behaving as before; code that calls a service directly, such as a scheme's own spec, passes one: `service(headers, new URLSearchParams())`. `resolvePrincipal` takes it as an optional fourth argument.

  A scheme can read a signed credential from the request URL, the way a capability URL (`GET /files/42?grant=<payload>.<mac>`) carries one: every scheme is handed `query: URLSearchParams` beside its headers, never the body, parsed once from `request.url` for the oRPC, OpenAPI, htmx, GraphQL and MCP answerers. A grant that is present and refused answers the new `CredentialRefused`, which the walk turns into `403` (as `UnderScoped`, with no scope hint) unless a later requirement accepts the caller; a missing one stays `Unauthenticated` and `401`. The resolved principal seeds the scheme's unit like a token's, so the runtime forks it and closes it once the answer is flushed, a streamed download included. Describe the scheme in `openApiDocument`'s `securitySchemes` as `{ type: "apiKey", in: "query", name: "grant" }`.

### Patch Changes

- @btravstack/config@0.44.0
  - @btravstack/contract@0.44.0
  - @btravstack/core@0.44.0
  - @btravstack/di@0.44.0

## 0.43.0

### Minor Changes

- 2e3662b: **Breaking: `HttpConfig` gains a required `streamBodyLimit` field.** A graph that provides `HttpConfig` by hand must add it; one bound by `HttpModule`, `GraphqlModule` or `http()` needs no change. `OrpcOptions.plugins` is now `StandardHandlerPlugin[]` from `@orpc/server/standard`, since oRPC removed adapter plugins in `2.0.0-beta.37`.

  Stream a body a route reads as a stream, under its own limit. An OpenAPI route declaring `openapi({ inputStructure: "detailed", requestBodyHint: "octet-stream" })` gets `input.body` as a `ReadableStream` while the client is still sending, bounded by the new `streamBodyLimit` option (`HTTP_STREAM_BODY_LIMIT`, default 1 GiB; `false` or `0` is unbounded) instead of `bodyLimit`. A declared `content-length` over the limit answers `413` before reading; a body that passes it errors its stream with `PAYLOAD_TOO_LARGE` and the request answers `413`, whatever the handler made of the error. Every other body keeps `bodyLimit` (`HTTP_BODY_LIMIT`) exactly as before, measured after request decompression. The catalog moves to oRPC `2.0.0-beta.44`.

### Patch Changes

- @btravstack/config@0.43.0
  - @btravstack/contract@0.43.0
  - @btravstack/core@0.43.0
  - @btravstack/di@0.43.0

## 0.42.0

### Minor Changes

- b1c37f2: Add `protectedResourcePerHost()`: Protected Resource Metadata (RFC 9728) for a deployment serving one domain per tenant. The resource identifier is derived per request from its host and `HTTP_RESOURCE_PATH`, and admitted only when the application's `ServedHosts` port (handed the request unit's `AbortSignal`) vouches for that host: the metadata document and the `WWW-Authenticate` challenge on the `401` and the typed scope `403` name that host's resource, while an unserved or forged host gets a `404` and no challenge. `HttpChallenges` also takes an `HttpRequestChallenge`, which the runtime settles before dispatch for a request on its path alone.

### Patch Changes

- @btravstack/config@0.42.0
  - @btravstack/contract@0.42.0
  - @btravstack/core@0.42.0
  - @btravstack/di@0.42.0

## 0.41.0

### Patch Changes

- @btravstack/config@0.41.0
  - @btravstack/contract@0.41.0
  - @btravstack/core@0.41.0
  - @btravstack/di@0.41.0

## 0.40.0

### Patch Changes

- @btravstack/config@0.40.0
  - @btravstack/contract@0.40.0
  - @btravstack/core@0.40.0
  - @btravstack/di@0.40.0

## 0.39.1

### Patch Changes

- Updated dependencies [1c3e10b]
  - @btravstack/core@0.39.1
  - @btravstack/config@0.39.1
  - @btravstack/contract@0.39.1
  - @btravstack/di@0.39.1

## 0.39.0

### Minor Changes

- dfe5898: Challenge verified Bearer credentials missing a route scope with `insufficient_scope`, one sufficient scope alternative and matching protected-resource metadata. Preserve application challenges and keep business, cookie and API-key refusals separate. Custom Bearer authenticators opt in with `bearer: true`.

### Patch Changes

- @btravstack/config@0.39.0
  - @btravstack/contract@0.39.0
  - @btravstack/core@0.39.0
  - @btravstack/di@0.39.0

## 0.38.0

### Minor Changes

- f1eb578: Add `protectedResource()`, which makes an API an OAuth 2.0 protected resource a client without a token can discover (RFC 9728): it serves the metadata document under `/.well-known/oauth-protected-resource<path>` from `HTTP_RESOURCE_URI` and `HTTP_RESOURCE_AUTHORIZATION_SERVERS`, and a `401` for the resource's own URL carries `WWW-Authenticate: Bearer resource_metadata="…"` through the new `HttpChallenges` set port. A cleartext resource or authorization server is refused at boot unless `allowInsecure` is pinned.

### Patch Changes

- @btravstack/config@0.38.0
  - @btravstack/contract@0.38.0
  - @btravstack/core@0.38.0
  - @btravstack/di@0.38.0

## 0.37.0

### Patch Changes

- @btravstack/config@0.37.0
  - @btravstack/contract@0.37.0
  - @btravstack/core@0.37.0
  - @btravstack/di@0.37.0

## 0.36.0

### Patch Changes

- @btravstack/config@0.36.0
  - @btravstack/contract@0.36.0
  - @btravstack/core@0.36.0
  - @btravstack/di@0.36.0

## 0.35.1

### Patch Changes

- Updated dependencies [1c116d0]
  - @btravstack/contract@0.35.1
  - @btravstack/config@0.35.1
  - @btravstack/core@0.35.1
  - @btravstack/di@0.35.1

## 0.35.0

### Patch Changes

- @btravstack/config@0.35.0
  - @btravstack/contract@0.35.0
  - @btravstack/core@0.35.0
  - @btravstack/di@0.35.0

## 0.34.0

### Patch Changes

- @btravstack/config@0.34.0
  - @btravstack/contract@0.34.0
  - @btravstack/core@0.34.0
  - @btravstack/di@0.34.0

## 0.33.0

### Minor Changes

- f5ae34d: Application infrastructure now reaches request and job units with no forwarding. A module's `needs` list is optional: without it, what a module owes is inferred from its providers' `inject` records and its imports, and a root that leaves a port unsupplied is refused at `start`, naming the port. A `needs` list still states and checks an explicit boundary. A unit module reads whatever the application root provides, so the root no longer exports `Logger`, a database client or a configuration port for a unit's sake.

  Two placement rules are now enforced. A unit module that reads `Env` is refused at `start` (`UNIT READS CONFIGURATION — Env is application-scoped`), so configuration is parsed once, at boot. A unit module that provides a port the application scope already provides is refused (at boot for the modules a runtime lists, at the fork otherwise), since each unit would rebuild it; adding a member to one of the application's set ports stays allowed. The migration guide is the new how-to, _Share application infrastructure with units_.

  The bare starters are no longer public. `http` (`@btravstack/orpc-server`), `httpServer` (`@btravstack/http-server`), `amqp` and `temporal` left the packages' entry points, so a deployment root is always `HttpModule`, `GraphqlModule`, `AmqpModule` or `TemporalModule`. Each of those exports its runtime port for `start` to read, so no application writes that export by hand. A root that imported a bare starter becomes the matching module sugar, with the router, handlers or activities passed as its option.

### Patch Changes

- Updated dependencies [f5ae34d]
- Updated dependencies [f690c1c]
  - @btravstack/di@0.33.0
  - @btravstack/core@0.33.0
  - @btravstack/config@0.33.0
  - @btravstack/contract@0.33.0

## 0.32.0

### Patch Changes

- edbd7a3: Share application infrastructure export discovery across HTTP, GraphQL, AMQP, and Temporal roots. Worker modules automatically export visible Logger and HealthChecks ports while keeping business exports explicit and private providers hidden.
- Updated dependencies [edbd7a3]
  - @btravstack/core@0.32.0
  - @btravstack/config@0.32.0
  - @btravstack/contract@0.32.0
  - @btravstack/di@0.32.0

## 0.31.0

### Minor Changes

- 8a8468f: Add GraphqlModule to compose a GraphQL answerer, its authenticators, and its request modules with the HTTP runtime. GraphqlModule and HttpModule automatically expose the runtime ports and available Logger and HealthChecks infrastructure while keeping business exports explicit.

### Patch Changes

- 9ce7852: Harden validation, diagnostics and shutdown boundaries found by the repository audit:

  - Reject entity protocol names in declared and computed fields, and validate nested entities once per construction.
  - Omit malformed URL values from configuration errors and apply safe error rendering to Pino logs. Keep the stack's chosen log level as Pino's only filter without changing the supplied logger.
  - Report partially rejected SMTP sends with the rejected recipients so callers can retry them.
  - Reset SSE responses with queued headers when draining, and close Temporal connections after a worker outlives the drain deadline.
  - Correct the API-key authenticator documentation example and compile its actual source sample.
  - Clarify that the AMQP connection deadline includes topology initialization, including quorum leader election.

- Updated dependencies [9ce7852]
  - @btravstack/config@0.31.0
  - @btravstack/core@0.31.0
  - @btravstack/contract@0.31.0
  - @btravstack/di@0.31.0

## 0.30.1

### Patch Changes

- @btravstack/config@0.30.1
  - @btravstack/contract@0.30.1
  - @btravstack/core@0.30.1
  - @btravstack/di@0.30.1

## 0.30.0

### Patch Changes

- Updated dependencies [a590301]
  - @btravstack/core@0.30.0
  - @btravstack/config@0.30.0
  - @btravstack/contract@0.30.0
  - @btravstack/di@0.30.0

## 0.29.0

### Patch Changes

- 1d2ac78: New package: `@btravstack/oauth-client`, the client credentials half of an
  outbound token source. `oauthClient()` provides a `TokenSource` port over an
  OAuth 2.0 authorization server — configured from `OAUTH_ISSUER`,
  `OAUTH_CLIENT_ID` and `OAUTH_CLIENT_SECRET`, discovered lazily, a token kept
  per audience and scope until a minute before it expires, one fetch shared by
  concurrent callers, every fetch reported to `Observers` and an `oauth-client`
  health check. A refusal is a typed `TokenRefused` carrying the issuer's
  `error` code, an outage a `TokenIssuerUnavailable`. `staticTokenSource` is
  the in-process adapter a spec overrides with.

  `@btravstack/config` now exports `cleartext` and `cleartextRefused`, the rule
  `oidc()` and `jwtAuthenticator` refuse a cleartext issuer or JWKS by, moved
  out of `@btravstack/http-server` so a package that only calls out can apply it.

  The rule also refuses any scheme other than `https:` and `http:`, opt-in or not: a `file:` issuer or JWKS URL used to pass boot and fail on first use, and is now a `ConfigInvalid` at boot for `oidc()`, `jwtAuthenticator` and `oauthClient()` alike.

- Updated dependencies [1d2ac78]
- Updated dependencies [5bf7ace]
  - @btravstack/config@0.29.0
  - @btravstack/core@0.29.0
  - @btravstack/contract@0.29.0
  - @btravstack/di@0.29.0

## 0.28.0

### Minor Changes

- 3964fd7: `jwtAuthenticator` and `oidc()` take an `inject` record beside `principal`,
  which now receives the injected services as its second argument —
  `principal(claims, { trusted })` — so a claim check can read configuration or
  a port, such as an allow-list of trusted delegation subjects. Each injected port
  joins the scheme's needs.

  **Breaking:** `oidc` is curried, as `jwtAuthenticator` is — `oidc<P>()(options)`,
  or `oidc()(options)` — so an explicit principal type no longer defaults the
  type of `inject`.

### Patch Changes

- @btravstack/config@0.28.0
  - @btravstack/contract@0.28.0
  - @btravstack/core@0.28.0
  - @btravstack/di@0.28.0

## 0.27.0

### Patch Changes

- Updated dependencies [bd99464]
  - @btravstack/core@0.27.0
  - @btravstack/config@0.27.0
  - @btravstack/contract@0.27.0
  - @btravstack/di@0.27.0

## 0.26.0

### Minor Changes

- 0034a32: A variable a starter option can pin is now required in a boot's `env` unless the call pins it, and absent from it when it does: `jwtAuthenticator`, `oidc()`, `sessionAuthenticator`, `sessionCodec` and `outbox` infer their options as written, and their needs say `HTTP_JWT_ISSUER` (and the like) is required when the option is left out, optional when its value may be `undefined`, and not read when it is given. `Unpinned<O, K, V>`, `MaybePinned<O, K, V>` and `OptionsAs<O, T>` are the config helpers that spell it.
- 7c7ce8d: The environment variables a graph reads are in its type. A `Config` field names its variable and whether it must be set; `Config.provider` (and the new `Config.env`) put the names in the provider's needs as `EnvReading<Required, Optional>`; every starter's module type names what it reads. `start`, `runMain` and `@btravstack/testing`'s `boot` type their `env` by it, with the kernel's own variables: a required variable must be present, and a misspelt or unread one is a compile error. `StartEnvironment<typeof Root>` types an environment kept apart from the call. A reader that names nothing — `Env` injected whole, a hand-written `ConfigField<T>` — keeps the environment open, as before. A variable a starter option can pin is optional in the type.

### Patch Changes

- Updated dependencies [0034a32]
- Updated dependencies [7c7ce8d]
  - @btravstack/config@0.26.0
  - @btravstack/core@0.26.0
  - @btravstack/contract@0.26.0
  - @btravstack/di@0.26.0

## 0.25.0

### Minor Changes

- c8e1023: `jwtAuthenticator` and `oidc()` take a `variablePrefix` naming the variables an instance reads (`<prefix>_JWKS_URI`, `_ISSUER`, `_AUDIENCE` for a JWT scheme, default `HTTP_JWT`; `<prefix>_ISSUER`, `_CLIENT_ID`, `_CLIENT_SECRET`, `_REDIRECT_URI` for a login, default `HTTP_OIDC`), so a second one is configured from the environment like the first. Its `ConfigInvalid` and its cleartext refusal name the instance's own variable.

  `oidc()` now seals the issuer and client id it is configured with into the session, and `sessionAuthenticator` accepts only sessions from its own login — read from `HTTP_OIDC_ISSUER` and `HTTP_OIDC_CLIENT_ID`, or under `<variablePrefix>`, or pinned with `issuer` and `clientId` — so one login's session is never read by another login's scheme. The scheme now needs `Env` and fails startup with `ConfigInvalid` when either variable is unset. Sessions sealed before the upgrade carry neither and are refused: browsers sign in once more.

### Patch Changes

- @btravstack/config@0.25.0
  - @btravstack/contract@0.25.0
  - @btravstack/core@0.25.0
  - @btravstack/di@0.25.0

## 0.24.0

### Patch Changes

- Updated dependencies [a247848]
  - @btravstack/di@0.24.0
  - @btravstack/config@0.24.0
  - @btravstack/core@0.24.0
  - @btravstack/contract@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [4f6c649]
  - @btravstack/di@0.23.0
  - @btravstack/config@0.23.0
  - @btravstack/core@0.23.0
  - @btravstack/contract@0.23.0

## 0.22.0

### Patch Changes

- @btravstack/config@0.22.0
  - @btravstack/contract@0.22.0
  - @btravstack/core@0.22.0
  - @btravstack/di@0.22.0

## 0.21.0

### Minor Changes

- 888df26: Split the HTTP runtime from its oRPC, htmx, and GraphQL answerers. Each protocol now has an explicit package and required peers. Add a separate GraphQL gateway that calls the order oRPC API. The GraphQL answerer binds its own typed request units, disables Yoga's wildcard CORS and console logging defaults, and accepts Yoga plugins for schema-specific controls.

### Patch Changes

- @btravstack/config@0.21.0
  - @btravstack/contract@0.21.0
  - @btravstack/core@0.21.0
  - @btravstack/di@0.21.0

## 0.20.0

### Minor Changes

- d840ad5: Serve a contract's conventional HTTP routes through oRPC's OpenAPI handler while keeping RPC and document publication separate.

### Patch Changes

- a4cd24d: Match htmx fragment routes against the shared parsed pathname so absolute-form request targets reach their fragments.
- Updated dependencies [94d088d]
  - @btravstack/core@0.20.0
  - @btravstack/config@0.20.0
  - @btravstack/contract@0.20.0
  - @btravstack/di@0.20.0

## 0.19.0

### Minor Changes

- a3ce035: **`overridden` reaches inside a unit module, so a composition root stays a constant.** `overridden(root, providers, { unit: { user: [Provider(OrderRepository)(…)] } })` substitutes a provider inside the module a root binds for a unit kind — `user` or any HTTP scheme, `message` on AMQP, `activity` on Temporal — where a root-level override could not see it, since a unit module is forked per unit after the root is built. An application no longer writes its root as a factory over its kinds for a spec's sake.

  The kernel applies the overrides at boot, before the runtime starts, and the drift gate fires there as a `Defect`: a kind the runtime binds no module for, a port that kind's module no longer provides, two overrides for one port in one kind, or one module bound under two kinds. A unit override's error channel must be `never`, as a fork's is — refused at compile time.

  `@btravstack/core` exports the `UnitOverrides` set port `overridden` contributes to, and `Runtime` gains an optional `units` record — the modules a runtime forks, by kind — which the three shipped runtimes and `testRuntime` now declare. A hand-rolled runtime that omits it refuses every unit override at boot rather than ignoring it.

  `overridden(root, [])` also no longer widens the error channel to `unknown`.

- c268e03: Peer ranges now start at a version that installs. The consumer check installs each package alone with its required peers at the lowest version each range admits, and three ranges admitted releases that could not be installed or loaded:

  - `@btravstack/amqp-worker` and `@btravstack/temporal-worker`: `unthrown` is `^5.7.0`. It said `^5.0.0`, but `@amqp-contract/worker` and `@temporal-contract/worker` depend on `@unthrown/standard-schema` and `@unthrown/saga`, which require `unthrown ^5.7.0`, so a strict-peer install of any 5.0–5.6 was refused.
  - `@btravstack/http-server`: the `@orpc/*` peers are `^2.0.0-beta.28`. They said `^2.0.0-beta`, which admitted betas without the `@orpc/server/plugins` export the package imports, so it did not load. 2.0.0-beta.28 is the beta it is built and tested against.

  These narrow peer ranges, so they ship as `minor`: on 0.x, a patch would land inside consumers' `^0.x` ranges and fail a strict-peer install.

- 4244b60: Align the affected starters' Node floors with their required dependencies and publish Temporal as ESM only. Bound cleanup after failed construction, preserve canonical entity projections and source compatibility with TypeScript 5.9, and document Prisma's first-use pool requirement.
- 3ed93a4: **Breaking: `csrfOn` is no longer exported from `@btravstack/http-server/session`.** It is the runtime's own decision of whether `csrf` defaults on, re-exported by the session subpath with no user in code, tests, examples or docs. Set `csrf` on `http()` / `HttpModule`, or contribute `cookieScheme()`, as before.

### Patch Changes

- 23a1262: A handler that rejects after flushing its headers now has its socket reset, as a synchronous throw already did, instead of leaving the client and the unit open until shutdown. A bound unit module is now discharged only of its own scheme's principal — `anonymous`'s of none — so a root whose module needs a principal its kind is never seeded with is refused at `start` instead of answering `500`.
- 87d9814: `HttpModule` now refuses a root that leaves a request-scope kind unbound. When the router or the fragments come from `auth.units<…>()`, every declared kind the root serves must appear on `unit` — a missing kind is `Property '<kind>' is missing`, and a root with no `unit` at all is refused against `"UNBOUND UNIT KINDS — units<…>() declared them, so bind each on unit"`. Such a root used to compile and then fork `anonymous`'s module, or nothing, under a leaf reading `context.unit`, answering `500`. To migrate, bind each kind the compiler names, with the module you passed to `units<…>()` for it. A declared kind none of the root's answerers serves stays optional.
- Updated dependencies [8e0461b]
- Updated dependencies [a525ecb]
- Updated dependencies [fb06cd9]
- Updated dependencies [a3ce035]
- Updated dependencies [4244b60]
  - @btravstack/core@0.19.0
  - @btravstack/di@0.19.0
  - @btravstack/config@0.19.0
  - @btravstack/contract@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [afae28b]
- Updated dependencies [7e26f15]
  - @btravstack/core@0.18.0
  - @btravstack/config@0.18.0
  - @btravstack/contract@0.18.0
  - @btravstack/di@0.18.0

## 0.17.0

### Minor Changes

- c790c0c: **New: `headersTimeoutMs` and `requestTimeoutMs`, read from `HTTP_HEADERS_TIMEOUT_MS` and `HTTP_REQUEST_TIMEOUT_MS`.** The listener never set either, so Node's defaults applied silently and nothing tested them. Both are now stated and pinnable, like `bodyLimit`.

  A client that is still sending its headers past the first bound, or its whole request past the second, gets `408 Request Timeout` and a closed socket. The defaults are Node's own (60 s and 300 s), so nothing changes for a deployment that sets neither. Each must be at least `1`, because `0` would mean no bound.

  The request bound covers what the client sends, never the response, so a long-lived event stream is not cut. A headers bound set above the request bound is held to the request bound. Node would otherwise refuse that pair at boot.

  Node only checks these bounds periodically. The check now runs at least as often as the tighter bound, so a short bound fires on time instead of up to 30 s late.

- 10ee418: Peer ranges now name versions each package can actually be installed and tested with. Both bumps are `minor` because they narrow a peer: on `0.x`, a patch would land inside consumers' `^0.16.0` ranges and fail a strict-peer install they never opted into.

  - `@btravstack/http-server`:
    - `@unthrown/orpc` is `^0.2.0`. It said `^0.1.0`, which on a `0.x` line excludes the 0.2.0 this package is built against, so a consumer installing both under `strictPeerDependencies` was refused.
    - `unthrown` is `^5.7.0`. It said `^5.0.0`, but `@unthrown/orpc@0.2.0` itself requires `unthrown ^5.7.0`, so every `unthrown` 5.0–5.6 the old range admitted could not be installed beside it.
  - `@btravstack/mailer`: `nodemailer` is `^10.0.14`. It said `^9.0.0`, which excluded the 10.x line the package runs on and admitted the releases GHSA-v53p-9fqp-m79j and GHSA-prgh-xp8r-p3m5 cover. 10.0.14 is the release this is built and tested against; 10.0.6 through 10.0.14 each fix a linear-time parsing or SMTP denial-of-service issue. An application on an earlier nodemailer must move to 10.0.14 or later.

### Patch Changes

- 85a3ff5: **The root entry point no longer requires `jose`.** `jose` is an optional peer, needed only by the `/jwt` and `/session` subpaths, but the root `@btravstack/http-server` imported `CookieSchemes`, `cookieScheme` and `csrfOn` from the session module, which imports `jose` at its top level. So an application that never verified a token or logged a browser in, and therefore never installed `jose`, failed to load the package at all with `ERR_MODULE_NOT_FOUND`.

  Those three now live in a module that does not touch `jose`, and `/session` still exports them, so no import changes. A spec walks every runtime import reachable from the root entry and fails if any of them is an optional peer.

- Updated dependencies [6a06eae]
- Updated dependencies [acbb93a]
- Updated dependencies [f050da2]
- Updated dependencies [3538048]
- Updated dependencies [c0b9e08]
  - @btravstack/contract@0.17.0
  - @btravstack/core@0.17.0
  - @btravstack/config@0.17.0
  - @btravstack/di@0.17.0

## 0.16.0

### Minor Changes

- b468999: Closed the three open bugs from the 2026-09-16 audit. Each was silent: a
  wiring mistake that compiled, a metric that reported success, and a deploy
  that reported it had updated a schedule it had not.

  **Two distinct port classes sharing one id is a `WiringDefect` at plan, not a
  development-only warning.** Runtime identity is the id string, so a provider
  registered against one class silently answered a dependant holding the other —
  two packages each declaring `Port("Logger")`, or two copies of one package in
  one graph. `port.ts`'s `console.warn` is per module instance and skipped under
  `NODE_ENV=production`, which is exactly the case it could not see. The check
  walks every `deps` entry as well as every `provides`, because the dependency
  side is where the silent read happens, and it runs **after** the
  duplicate-provider check: a piece-mint helper (`api.HtmxGet(path)`,
  `api.OrpcController(contract, key)`) returns a fresh class per call and relies
  on the shared id to make two pieces at one path a duplicate provider, which is
  the diagnostic a slice author can act on. The old
  `"registered as both a set port and an ordinary port"` message is gone —
  `many` is read off the class, so that conflict is always two classes and this
  check names the cause instead.

  **A client-aborted HTTP request no longer records `ok 200`.**
  `ServerResponse.statusCode` defaults to `200` and nothing rewrites it when a
  socket dies, so a caller who walked away mid-body, and a `text/event-stream`
  the drain reset, both landed in the successes. The outcome now reads
  `response.writableFinished`, and `aborted` joins `method`/`answerer`/`status`
  as a fourth dimension — a boolean, so the cardinality argument for the other
  three is untouched — which is what separates a deploy's own stream resets from
  a genuine `500`.

  **An inbound `x-request-id` is adopted only if it matches `/^[\w.-]{1,128}$/`.**
  It was taken trimmed and otherwise unchecked, and it lands on every log line
  and every span, so a caller could send a megabyte of it or a newline. The
  `traceparent` path already validated; this is the same rule for the other
  header, and it subsumes the non-blank check.

  **An absolute-form request target routes to its mount.** `GET
  http://host/rpc/x`, which some forward proxies send, was split on `?` and
  prefix-matched, so it matched no answerer and took the runtime's own `404`.
  Routing now reads `URL.parse(request.url, "http://x").pathname` — `URL.parse`
  rather than `new URL`, so a target no parser accepts cannot throw out of the
  request callback into the kernel's uncaught handler.

  **`ensureSchedule` reconciles the action's `workflowType` and `args`, and
  `policies`, not `spec` alone.** The rationale for preserving them said the
  handle's `update` validates nothing; measured against
  `@temporal-contract/client@8.0.0-beta.9`, it validates `action.args[0]` against
  the named workflow's input schema and answers `WorkflowValidationError` — which
  was already in this function's error union. So the caution bought exactly the
  failure it meant to prevent: a deploy that changed the workflow's arguments
  answered `"updated"` while the server kept firing the old action. `state` is
  still preserved (an operator's pause survives a deploy), and so are `memo`,
  `searchAttributes` and the action's optional overrides — rebuilding the action
  wholesale means reproducing `create`'s own assembly here, which is a copy that
  drifts.

### Patch Changes

- Updated dependencies [6b11977]
- Updated dependencies [b468999]
  - @btravstack/contract@0.16.0
  - @btravstack/di@0.16.0
  - @btravstack/config@0.16.0
  - @btravstack/core@0.16.0

## 0.15.0

### Minor Changes

- 58b03ba: Closed four ways the HTTP auth and contract surfaces reported something they
  were not.

  **A cleartext JWKS endpoint is refused at boot.** `jwtAuthenticator` handed an
  `http:` `HTTP_JWT_JWKS_URI` straight to `jose`, while `oidc()` had refused a
  cleartext issuer since it shipped — the same class of value, two answers, and
  the silent one was the sharper hole: a key set carries public keys, so anything
  on the path substitutes its own signing key and mints tokens this process
  accepts, with no secret to steal first (RFC 8725 §3). One rule now serves both,
  with the same loopback exception (`localhost`, `127.0.0.1`, `[::1]`) and the
  same opt-out posture. `allowInsecureJwks: true` is the new option, `oidc()`'s
  `allowInsecureIssuer` under another name.

  **A JWKS or issuer outage is reported rather than swallowed.** Every
  `jwtVerify` rejection became a bodyless `401` with nothing recorded, so a
  key-rotation incident presented as every client in the world suddenly sending
  bad credentials. A refusal the TOKEN caused is still silent — the endpoint must
  not be an oracle for which part an attacker got wrong — but one the issuer's
  key set caused now settles an `Observers` operation (`component: "jwt"`,
  `name: "verify"`, `outcome: "error"`) with a bounded `reason` and the library's
  own cause. The status is unchanged: there is genuinely nothing that can
  authenticate anyone, and a `503` would mean putting a transport's status in a
  seam that names no protocol.

  **`openApiDocument` keeps the `security` of a procedure that renamed itself.**
  The fold keyed on the contract path while `@orpc/openapi` writes
  `meta?.operationId ?? path.join(".")`, so a procedure with an `operationId` of
  its own published with no `security` at all — which a reader takes as public.
  The walk now computes the id through the generator's own accessor, so the two
  agree by construction.

  **`oidc()` contributes its own `CookieSchemes` member, and is therefore
  spread**: `...oidc({ principal })`. It reads `__Host-oidc`, seals
  `__Host-session` and serves a state-changing `POST <prefix>/logout`, and
  contributed nothing — so a root composing it and `sessionCodec()` without
  `sessionAuthenticator` ran with CSRF off. The rule to carry forward is that
  whatever reads or writes a cookie contributes, whether or not it is an
  authenticator.

### Patch Changes

- 2ee30d9: `@btravstack/http-server` states its resolution requirement: `node16` or
  `nodenext`.

  Its `/jwt`, `/session` and `/oidc` subpaths publish no `typesVersions` shim, so
  the legacy `moduleResolution: "node"` — which ignores `exports` entirely —
  resolves no types for them. That is a decision rather than an omission: a
  `typesVersions` block is a hand-kept mirror of the `exports` map that nothing
  compares against, and a consumer on legacy resolution cannot use this stack
  anyway, since every relative import here carries a `.js` suffix for the same
  reason.

  A new gate, `internal/consumer-check`, asserts it: it packs every published
  package, installs the tarballs into a throwaway project, and runs
  `@arethetypeswrong/cli --profile node16` plus `publint` on each — so a
  regression under `node16`, `bundler` or ESM/CJS fails, and `node10` is ignored
  on purpose.

- Updated dependencies [5accb9b]
- Updated dependencies [5f5efef]
- Updated dependencies [f0686e1]
- Updated dependencies [e747896]
- Updated dependencies [01318f8]
  - @btravstack/di@0.15.0
  - @btravstack/core@0.15.0
  - @btravstack/config@0.15.0
  - @btravstack/contract@0.15.0

## 0.14.0

### Minor Changes

- acf4400: `csrf` is a named option, on by default once a composed scheme reads a cookie

  `csrf?: boolean` joins CORS, body limits, compression, security headers and
  authentication as handler configuration on `orpc()`, `http()` and `HttpModule`.
  Left unset it is **on exactly when a composed scheme reads a cookie**, which is
  a fact about the graph rather than a line somebody remembered to write:
  `sessionAuthenticator` contributes to a set port, and composing it is what turns
  the check on.

  The check is stateless — no token and no form field. A state-changing request
  (`POST`/`PUT`/`PATCH`/`DELETE`) carrying cookies must be same-site by
  `Sec-Fetch-Site`, or, from a client that sends no fetch metadata, carry an
  `Origin` whose host matches the request's own; otherwise it is refused with
  `403` before anything is dispatched and before a unit is opened. oRPC's
  `GetMethodCsrfProtectionHandlerPlugin` rides the same flag, so a cross-site
  `GET` at an RPC mount is refused too.

  A graph that composes no cookie-reading scheme is unaffected, and `csrf: false`
  turns it off.

- b62f78c: `oidc()` logs a browser in over the authorization-code flow

  `oidc({ principal, ... })`, from `@btravstack/http-server/oidc`, is the other
  half of the session: `sessionCodec` seals a principal, and this is what
  authenticates one. It is an answerer — one `HttpHandler` member beside
  `orpc()` and `htmx()` — mounted at `prefix` (default `/auth`) and serving
  three routes. `openid-client` is its optional peer, behind that subpath.

  `GET <prefix>/login?return=<path>&as=<hint>` seals a PKCE verifier, `state`,
  `nonce` and where to return to into a five-minute `__Host-oidc` cookie and
  redirects to the provider — `return` being the seam `htmx({ login })` writes,
  and `as` riding through as `login_hint`. `GET <prefix>/callback` checks the
  returned `state` against that cookie, exchanges the code against the
  **registered** redirect URI rather than anything built from `Host`, and seals
  `principal(claims)` into `__Host-session`, writing `Session.scopes` from the ID
  token's `scope` claim and `Session.sid` from `sid`. `POST <prefix>/logout`
  clears the session and sends the browser to the provider's
  `end_session_endpoint`, parameterless.

  Discovery runs once, at boot: a provider that is not there is a modeled
  `OidcUnreachable` naming the issuer, not a `500` on the first login, and the ID
  token's signature is checked rather than trusted for having come over TLS.
  `return` is decoded exactly once and kept only when it stays on this site.
  `issuer`, `clientId`, `clientSecret` and `redirectUri` pin `HTTP_OIDC_ISSUER`,
  `HTTP_OIDC_CLIENT_ID`, `HTTP_OIDC_CLIENT_SECRET` and `HTTP_OIDC_REDIRECT_URI`.

  Each route is an operation reported to `Observers`: a refusal settles `error`
  carrying its own `reason` and clears the spent transient, so a rotated client
  secret does not read as a spike of bad logins. It costs a root nothing —
  `http()` already contributes the no-op observer, and now exports the port so a
  sibling provider can report to the same set.

  A `return` path goes through `forLocation` where it becomes a `Location`:
  Node's header validator refuses every code point above U+00FF, so `/订单/1`
  would otherwise pass the same-site guard and then fail the response with the
  authorization code already spent. `forLocation` rather than `encodeURI`,
  because the value a browser sent is already percent-encoded and the seam
  decodes it exactly once — `encodeURI` would re-encode that `%` and land a real
  user on `/orders/a%2520b/row`.

  `htmx({ login })` — and `HttpModule({ fragmentsLogin })`, which forwards it —
  are the other half of the seam and are new here too: set one and a fragment
  route whose `requires` resolves `Unauthenticated` sends the caller to that
  login ROUTE carrying `?return=` (a `303` for a navigating browser, a `401`
  with `HX-Redirect` for a request htmx made) instead of answering a bare `401`.
  An under-scoped caller still gets `403` either way. A consumer has to set one
  of them to reach `oidc()` at all.

  An `http:` issuer is refused at boot — a `ConfigInvalid` naming
  `HTTP_OIDC_ISSUER` — unless its host is loopback (`localhost`, `127.0.0.1`,
  `[::1]`) or `allowInsecureIssuer: true` is pinned on `oidc()`. Cleartext sends
  the client secret, the authorization code and every token in the open, and the
  `allowInsecureRequests` this package applies for such an issuer is the check
  that would otherwise have refused it. An option rather than a variable, because
  its silent change is a security regression.

  `http()` exports `Observers` beside `httpServer()`, so a root that imports the
  oRPC sugar and provides `oidc()` discharges the answerer's own need without
  writing an observability line.

  `SessionCodecService` now publishes `ttlSec`: a login has to write the lifetime
  the codec stamps into the cookie's `Max-Age`.

  **Breaking:** `sessionAuthenticator`'s `cookie` option is gone, and the name it
  defaulted to is exported as `SESSION_COOKIE`. `oidc()` seals that cookie, so a
  scheme able to read a different one is a deployment where every login succeeds
  into a cookie nothing reads — a redirect loop with no compile error and no
  runtime error. Both sides name one constant instead.

- 3757ab6: `sessionAuthenticator` makes the session cookie a scheme

  `sessionAuthenticator<P>()({ cookie?, scopes?, principal? })`, from
  `@btravstack/http-server/session`, is a third shipped scheme beside
  `jwtAuthenticator` and `apiKeyAuthenticator`: bind it in
  `defineHttp({ authenticators })` and `requires: [{ session: [] }]` on a
  fragment route or `authenticated({ session: [] })` on a procedure work with
  nothing new.

  It injects `SessionCodec` rather than holding keys, so a root composing it
  without `sessionCodec()` is refused at the `HttpModule` call and the codec that
  reads a cookie is the one that sealed it. The cookie defaults to
  `__Host-session` — a prefix the browser enforces — and is matched by name
  exactly. `scopes` is the vocabulary, decided once at composition, and the grant
  is its intersection with the session's own; `Session` carries `scopes` for it.
  No cookie, a cookie no key opens, an expired session and a principal the
  application declines are one `Unauthenticated`.

- dfad5c9: `Config.list` reads a comma-separated variable, and
  `@btravstack/http-server/session` binds one

  `Config.list(variable, { default?, min? })` answers `readonly string[]`: entries
  are trimmed, empty ones dropped, and a list shorter than `min` (default `1`) is
  named against the variable, by the same rule a pin and a default take.

  `sessionCodec({ keys?, ttlSec? })`, behind `@btravstack/http-server/session`
  with `jose` as an optional peer, is the storage-free half of a session cookie:
  `seal` turns a principal into a `dir` + `A256GCM` JWE stamped with its own
  lifetime, `unseal` turns a cookie back into a session or into nothing. Keys come
  from `HTTP_SESSION_KEYS` — the first seals, every one unseals, so rotation is
  prepend, deploy, drop.

- 9d560b1: The session codec seals login state under its own marker

  `SessionCodecService` carries a `transient` pair beside `seal`/`unseal`:
  `codec.transient.seal(state)` takes the login flow's own record of strings — a
  PKCE verifier, `state`, `nonce`, where to return to — and seals it with the SAME
  keys under `typ: "oidc"` and a fixed lifetime of `TRANSIENT_TTL_SEC`, five
  minutes; `codec.transient.unseal(cookie)` requires that marker back and answers
  the state with the codec's own stamps stripped, or nothing.

  The session reader keeps requiring `typ: "session"`, so the two purposes refuse
  each other in both directions: a transient replayed under the session cookie's
  name is anonymous, and a session presented as login state is nothing. Five
  minutes is a constant rather than an option — a login that takes longer is a
  login to start again — and the pair lives on the codec rather than a second
  provider because the decoded keys live inside the codec.

### Patch Changes

- Updated dependencies [dfad5c9]
  - @btravstack/config@0.14.0
  - @btravstack/core@0.14.0
  - @btravstack/contract@0.14.0
  - @btravstack/di@0.14.0

## 0.13.0

### Minor Changes

- 8afca14: `jwtAuthenticator`'s `jwks`, `issuer` and `audience` are now OPTIONAL, and bound
  from `HTTP_JWT_JWKS_URI`, `HTTP_JWT_ISSUER` and `HTTP_JWT_AUDIENCE` when they
  are not supplied — the option PINS its variable, the shape `http({ port })`
  already has against `PORT`. All three vary by deployment and none by code:
  staging and production authenticate against different issuers, a JWKS endpoint
  moves, and the audience is the deployment's own name. A variable nobody pinned
  and nobody set is a `ConfigInvalid` naming it, at startup, with every offending
  variable in one message.

  The `string | readonly string[]` forms of `issuer` and `audience` are gone: an
  environment carries one string, and a second accepted issuer is a second
  authenticator. The prefix is `HTTP_JWT_` rather than `HTTP_JWT_<SCHEME>_`,
  because two schemes reading the same three variables are one scheme; a genuine
  second issuer pins all three explicitly, exactly as a test does.

  `HttpAuthenticator<P, Scope>()` gains a `make` arm beside `sync` — the pair di's
  `Provider` has, and naming both is refused. `make` answers
  `AsyncResult<AuthenticatorService<P, Scope>, E>` and its `E` becomes the
  description's, which `Authenticator<P, Scope, N, E>` and the scheme's own di
  provider now carry: a scheme whose configuration is wrong fails the BOOT with a
  typed error instead of constructing happily and refusing every caller with a
  401 that carries no reason. `jwtAuthenticator`'s piece reads `Env`, and
  `HttpModule` now carries that for every provider in the root, its schemes
  included — a root writes no `needs` line for one, the same way it never restated the starter's own `Env`.
  A scheme owing any other unmet port is still refused at the `HttpModule` call.

  `@btravstack/config` gains `Config.url(variable, options?)`, a string field
  validated with `URL.canParse` — the value a consumer hands to `new URL`,
  checked before it gets there, because a throw inside a provider's `make` is a
  `Defect` naming no variable. `HTTP_JWT_JWKS_URI` is bound through it, so a
  scheme-less URI is the same `ConfigInvalid` as an unset one.

  It also gains `Config.parse(port, schema)(env)`, the
  validate-then-`ConfigInvalid` step `Config.provider` performs, lifted so a piece
  that is already its own provider can run it — `Config.provider` is now a caller
  of it, so there is one home for that step rather than two copies.

- 8c03f9a: Server-sent events are supported through the HTTP starter. An open
  `text/event-stream` response whose headers have flushed is reset when the
  drain begins, at beat 3's start, so the client reconnects to a replica that
  is staying and the unit is counted `completed` rather than `abandoned`. `GET`
  is admitted on a procedure whose output is an event iterator, which is the
  one request a browser's `EventSource` can send.
- 4808582: **Breaking.** `StartOptions.unit` is removed. A runtime forks the unit scope
  itself: a unit's work receives a `UnitHost` — `{ ctx, fork }` — and
  `fork(module, seed)` builds `module` the runtime chose over the application
  context plus a seed, torn down by the kernel when the unit settles, inside
  the unit as before.

  Each starter binds its own module instead, on its own options —
  `http({ unit: { anonymous } })`, `amqp({ unit: { message } })`,
  `temporal({ unit: { activity } })` — and forks it where it handles the
  request, the delivery or the activity. There is no separate gate for a bound
  module's own unmet needs: they join the starter's ordinary `Needs` channel,
  exactly like an import's, and surface through `start`'s existing
  `UNSATISFIED DEPENDENCIES` diagnostic.

  `HttpAnswerer.handle` gains a fourth parameter, `host: UnitHost<never>` —
  appended rather than inserted, so an answerer that does not fork is unchanged.
  `testRuntime` is generic over the module bound on `unit`, and what that module
  needs joins `TestRuntime.module`'s own `Needs`, so a test composition that
  cannot satisfy it is refused at `start` rather than on the first `submit()`.

  `Module.forkScope` accepts a typed `seed` — entries seeded from outside the
  module tree are subtracted from the gate the same way the parent's own
  exports are — though no starter seeds anything yet; each forks with `[]`.
  `testRuntime(name, { unit })` forks per submitted unit; `bootFixture` no
  longer takes `unit`.

  `UnitSpanModule` moves with them: it is no longer composed as `start`'s
  `unit`, but bound on a starter's own option — `unit: { anonymous:
  UnitSpanModule }` — and forked by the runtime around every unit it opens.

  Behaviour change: both HTTP answerers now fork **exactly once dispatch has
  cleared every guard**, so a request that never reaches a handler never opens
  a unit scope — the runtime's own `404`, a request oRPC's schema refuses before
  dispatch, one `principalMiddleware` refuses, and an htmx request refused by
  auth or by body validation. For a consumer whose unit module provides a
  request-scoped logger, those four now log nothing where they used to log a
  request's worth of lines.

- 79b07ec: **Breaking.** A unit is opened under a KIND, and the kind's own module is what
  the runtime forks — seeded with what the unit was opened for, and read back by
  a leaf through `context.unit`.

  **`defineHttp` is two steps now.** `defineHttp({ authenticators })` mints one
  principal port per declared scheme, on `auth.principals`, and a second call —
  `auth.units<{ anonymous: typeof A; user: typeof U }>()` — retypes the **same
  object** by the module each kind binds. The kinds arrive on a second call for a
  reason a single call cannot have: a unit module names
  `auth.principals.<scheme>`, so its type depends on `typeof auth`; if `auth` in
  turn depended on the modules the kinds bind, the two would be mutually
  recursive and TypeScript reports `TS7022`. Nothing is rebuilt, and an
  application that never calls `units<…>()` is unchanged. `principalPort`,
  `Principals`, `Kinds` and `UnitsOf` are exported.

  **`unit` is a record of kind → module** on `http()`, `httpServer()` and
  `HttpModule` — `anonymous` for a leaf that asked for no credential, else the
  scheme that resolved one. A scheme that binds no module **falls back to
  `anonymous`**, so `unit: { anonymous: RequestModule }` keeps its meaning and a
  graph binding only that needs no change. A request forks nothing only when the
  scheme and `anonymous` both bind no module. The fallback is deliberate: an unbound kind forking nothing would
  make every existing application silently lose its request scope on precisely
  its authenticated procedures.

  **`context.unit`, on all three transports.** Every piece — and every
  whole-record composer beside it: `OrpcController`, `OrpcRouter`,
  `AmqpHandler`, `AmqpHandlers`, `HtmxGet`, `HtmxPost`,
  `TemporalWorkflowActivities`, `TemporalActivities` — takes an optional
  `unit: { name: Port }` beside `inject`, declared once, and every leaf reads it
  as `context.unit.name`. On HTTP the record is filtered **per leaf** by the kind
  that leaf's own requirements select, with the `anonymous` fallback applied per
  scheme: a name the kind's module does not export is not a property, so reading
  it is TypeScript's own "property does not exist", and a leaf accepting several
  schemes keeps only what every one of their modules exports. Entries are lazy
  getters over the fork. A piece that declares no record compiles unchanged, and
  `context.unit` is `{}`.

  **Two seed ports.** `AmqpMessage(contract)` carries the validated delivery and
  `ActivityInput(contract)` the validated activity input; HTTP seeds
  `auth.principals[scheme]` with the identity that scheme resolved, whichever
  module ends up forked. A unit module naming a seeded port owes the composition
  root nothing for it — it is subtracted from what the starter reports — while
  everything else it needs still surfaces at `start`'s
  `UNSATISFIED DEPENDENCIES`.

  **Three gates.** `HttpModule` refuses a kind no request can open under, against
  `UNDECLARED UNIT KIND — …`: the bindable set is the kinds `units<…>()` declared
  when an answerer carries them — the router and the fragments both do, so a
  fragments-only root is gated the same way — else `anonymous` plus every scheme
  the answerers serve, read off their own authenticator ports. `AmqpModule` and
  `TemporalModule` refuse a bound module that does not export a port some piece —
  or the whole-record arm — injects, against `UNIT DOES NOT PROVIDE — …`, naming
  the port, including the case where no module is bound at all.

  **Signature changes beyond the added option.** `FragmentAnswer.handle` takes the
  handler's whole `context` object rather than the bare principal: it was
  `handle(principal, params, input)` and is now
  `handle({ principal, unit }, params, input)`. `AmqpHandler(contract, key)`,
  `TemporalWorkflowActivities(contract, key)` and the record arms of
  `AmqpHandlers(contract)` and `TemporalActivities(contract)` take
  `{ inject, unit?, sync }` rather than di's whole arm set — `value` **could**
  have carried the same record, since the options are each package's own and the
  declared record is what types it either way, and it was dropped so one arm reads
  the same as `@btravstack/http-server`'s `OrpcController` and `OrpcRouter` on all
  three transports.
  The record arm gives up di's `value`, `async` and resourceful forms for the whole record on all three transports; nothing in the repository needs one there, and a hand-written `Provider(port)` over the composer's port still works.

  **`http()`, `httpServer()`, `amqp()` and `temporal()` stay un-gated**, and
  structurally so: each takes its router, handlers or activities as a **need**,
  never as a value, so there is nothing to check a bound `unit` against. Their
  option keeps the wide record. A hand-rolled composition that wants the gate
  composes through `HttpModule`, `AmqpModule` or `TemporalModule`.

### Patch Changes

- Updated dependencies [3f48955]
- Updated dependencies [8afca14]
- Updated dependencies [4808582]
  - @btravstack/contract@0.13.0
  - @btravstack/config@0.13.0
  - @btravstack/core@0.13.0
  - @btravstack/di@0.13.0

## 0.12.0

### Patch Changes

- 97314ca: `traceIdOfTraceparent` is `@btravstack/core`'s, beside `releasedBy`.

  The parser was duplicated verbatim in `@btravstack/http-server` and
  `@btravstack/amqp-worker` — the same shape issue #24 hoisted `releasedBy` for.
  Every transport carrying an inbound trace needs the same answer, and two copies
  of a parser is two places for the all-zero rule to be forgotten.

  It takes the trace-id field and nothing else: the parent's **span id is
  dropped**, because `UnitMeta.traceId` is a correlation id rather than a span
  context, and an all-zero trace id is the specification's own "invalid" and is
  refused like a malformed header. A runtime pairs it with the rule its own
  headers need — adopt only a non-blank inbound id, since `traceId` defaults to
  `meta.id` when it is nullish and `""` is not.

  No behaviour changes in either runtime; the export is new.

- Updated dependencies [97314ca]
  - @btravstack/core@0.12.0
  - @btravstack/config@0.12.0
  - @btravstack/contract@0.12.0
  - @btravstack/di@0.12.0

## 0.11.0

### Patch Changes

- 4f6dc0b: An array gate names the missing key at every arity, and stands down when a
  piece's mint was already refused.

  The refusal was a fixed two-element tuple `[marker, missingKey]`, so TypeScript
  lined an array up against it — and named the key — only when the array happened
  to be two elements long. At one or three, the diagnostic carried the marker
  alone and the developer diffed the contract against the array by hand. It is now
  a tuple **as long as the array the caller wrote**: its head the caller's own
  elements, which match, and its last element the marker paired with what is
  missing. Measured on a one-element array:

  ```text
  … is not assignable to type 'readonly ["UNCOVERED HANDLERS — the contract declares a consumer this array does not cover", "right"]'.
  ```

  `UNCOVERED CONTROLLERS`, `UNCOVERED HANDLERS`, `UNCOVERED ACTIVITIES`,
  `OVERLAPPING CONTROLLERS` and `UNSLICEABLE CONTRACT KEY` all take the shape.

  **`@btravstack/http-server` gains a second fix.** A typo'd mint —
  `OrpcController(contract, "billing")` on a contract with no `billing` — is a
  `TS2345` listing every valid path, and the value TypeScript hands back is typed
  from the parameter it rejected, so its key reads as _all_ of them at once. That
  union contains `"v1"` and `"v1.orders"`, which is exactly what `Overlapping`
  refuses, and the router call then reported `OVERLAPPING CONTROLLERS` where
  nothing overlapped: first error right, loudest error wrong. Both array gates now
  stand down when an element's key is a union — the program does not compile
  either way, and the mint's own error is the one to read.

  New page: [Read a wiring error](https://btravstack.github.io/btravstack/how-to/read-a-wiring-error)
  — where the actionable sentence is, why the line is wide, what each marker
  means, and the two `TS4023` lines an application can turn off.

  Closes #204.

- Updated dependencies [f3cc6d5]
- Updated dependencies [f3cc6d5]
- Updated dependencies [51e67bd]
  - @btravstack/config@0.11.0
  - @btravstack/core@0.11.0
  - @btravstack/contract@0.11.0
  - @btravstack/di@0.11.0

## 0.10.0

### Minor Changes

- 54a4c6e: Two authenticators ship, so an application stops writing them by hand — the one
  area of this framework where "the application writes it" carries a security cost
  rather than a keystroke cost.

  `apiKeyAuthenticator<P>()({ keys })`, on the main entry point: a constant-time
  compare over SHA-256 digests, every configured key checked with no early return,
  and a missing header on the same path as a wrong one.

  `jwtAuthenticator<P>()({ jwks, issuer, audience, principal, scopes? })`, from
  `@btravstack/http-server/jwt` with `jose` as an optional peer: JWKS fetch, cache
  and rotation; an asymmetric-only algorithm allowlist, because a JWKS publishes
  public keys and accepting `HS256` beside them is the algorithm-confusion attack;
  `iss`, `aud` and `exp` required to be present — jose validates `exp` only when
  it is, so without that a signed token omitting it authenticates and never
  expires — with `nbf` honoured when present and clock tolerance defaulting to
  zero. Each scheme's scope vocabulary is inferred from what it grants, so it
  cannot name a scope nothing issues. Every failure is the same refusal, so the endpoint is not an oracle.

  Both are ordinary `Authenticator` values bound by name in
  `defineHttp({ authenticators })`, and a grant goes through the existing scope
  walk — no new checking surface. Password hashing and credential issuing are
  explicitly out of scope: both of these are on the verifying side.

- dfc126f: Observability is a set port now, and the `instrumented` flag is gone from every
  package that had one.

  `@btravstack/core` declares `Observers`, `observe` and `noObserver`. A starter
  reports what it did — an operation, then how it settled — and holds no `Logger`,
  `Meter` or `Tracer` of its own. `@btravstack/observability` contributes the
  member that writes a failure as a line; `@btravstack/observability/otel`
  contributes the one that opens the span and mints
  `btravstack.<component>.operations` and `.duration`.

  **The three servers gain RED metrics** they never had — rate, errors and
  duration per request, delivery and activity attempt, at the unit seam.

  **`instrumented` is removed, not deprecated**, from `http()`, `amqp()`,
  `temporal()`, `cache()`, `mailer()`, `storage()` and `prismaDatabase()`. It
  defaulted to `true` and put three ports in each module's `Needs`, so a root that
  wanted a cache and no OpenTelemetry SDK got a compile error naming them and had
  to pass an option to turn off something it never asked for. Now every one of
  those modules owes nothing beyond its adapter's own needs, and composing
  `observability()` and `otel()` is what turns the lines and the instruments on —
  with no call site to change.

  Two behaviour changes worth knowing:

  - **A successful operation writes no log line.** That is what the metric is
    for. `@btravstack/mailer` loses its `info` "mail sent" as a result; an
    application that wants an operator to see every send writes that line where it
    sends.
  - **`@btravstack/prisma` needs `Env` and `Logger`** — `Logger` for exactly one
    line, the `debug` saying engine tracing is off because `@prisma/instrumentation`
    is absent. That is a startup fact rather than an operation, so no observer can
    settle it.

### Patch Changes

- 9500292: The README install lines now pin the beta majors. `@orpc/*`,
  `@temporal-contract/*` and `@amqp-contract/*` each ship a `latest` dist-tag
  pointing at an older major, so the unversioned line installed the wrong one and
  the first run failed in type errors.
- Updated dependencies [dfc126f]
  - @btravstack/core@0.10.0
  - @btravstack/config@0.10.0
  - @btravstack/contract@0.10.0
  - @btravstack/di@0.10.0

## 0.9.0

### Minor Changes

- 22a90fc: feat(di)!: a provider declares its dependencies as a required `inject` key

  `Provider(Port)(deps, arm)` is now `Provider(Port)({ inject: deps, ...arm })`,
  one signature instead of two overloads discriminated by argument count. Every
  mint built on it moves with it — `Provider.member`, `Config.provider`,
  `api.OrpcController`, `api.OrpcRouter`, `api.HtmxGet`/`HtmxPost`,
  `HttpAuthenticator`, `AmqpHandler`/`AmqpHandlers`,
  `TemporalWorkflowActivities`/`TemporalActivities`. The array-of-pieces arm on
  the three composing forms is unchanged.

  `inject` is **required**. Optional, a mistyped key (`injec:`) is not caught by
  excess-property checking inside the arm union, so it would silently become a
  no-deps provider and fail later as di's unmet-dependency defect instead of at
  the call; required, the diagnostic names the property. A provider with no
  dependencies writes `inject: {}`, and its factory is handed one empty services
  record rather than no arguments.

  Migration is mechanical:

  ```diff
  -Provider(OrderRepository)(
  -  { db: OrderDatabase },
  -  { sync: ({ db }) => prismaOrderRepository(db) },
  -);
  +Provider(OrderRepository)({
  +  inject: { db: OrderDatabase },
  +  sync: ({ db }) => prismaOrderRepository(db),
  +});

  -Provider(AppConfig)({ value: { dbUrl } });
  +Provider(AppConfig)({ inject: {}, value: { dbUrl } });
  ```

### Patch Changes

- Updated dependencies [22a90fc]
  - @btravstack/di@0.9.0
  - @btravstack/config@0.9.0
  - @btravstack/core@0.9.0
  - @btravstack/contract@0.9.0

## 0.8.0

### Minor Changes

- 525ab53: htmx fragments: a second `HttpHandler` answerer, serving `Html` escaped by default.

  `html`/`raw` (`Html`, an object rather than a bare string) escape every
  interpolation by default; `raw(markup)` is the one way past the escaping, a
  visible act at the call site. The escaping is context-blind: it protects
  element text and a quoted attribute value, and nothing else — an unquoted
  attribute, an attribute name, a URL scheme and `<script>`/`<style>` contents
  are the caller's own responsibility.

  `api.HtmxGet(path, options?)` and `api.HtmxPost(path, options?)` mint a route
  straight from its path — no contract in between. `options.requires`, typed
  exactly as an oRPC procedure's `authenticated()` mark, gives a route the same
  principal and the same 401/403 path as a procedure. It is **not** an oRPC
  contract: a browser navigation is not an RPC call, so a route answers `Html`
  rather than a typed envelope, and its errors are the slice's own to recover
  into a rendered fragment rather than a declared union a client branches on.
  `HtmxPost` additionally takes `options.input`, the Standard Schema that
  validates the decoded form body. `ParamsOf<Path>` extracts a path template's
  `:name` segments at the type level.

  `api.HtmxFragments([piece, …])` composes an array of `HtmxGet`/`HtmxPost`
  pieces into one port, keyed by index. `htmx({ prefix? })` is the answerer, a
  second `HttpHandler` member alongside `orpc()`.

  `HttpModule({ router?, fragments?, fragmentsPrefix?, … })` composes a router,
  fragments, or both — supplying neither is refused at the call against a
  "SERVES NOTHING" gate. A scheme shared between the two is deduplicated by
  reference before it reaches `provides`; `HttpModuleOptions`'s leading generic
  parameters go from three (`RouterError, RouterNeeds, Auth`, when `router` was
  required) to two (`Router, Fragments`, both optional) for this.

  Limitations ship stated rather than discovered: the POST body decodes through
  `Object.fromEntries`, assumed `application/x-www-form-urlencoded` with no
  `content-type` check, so a `<select multiple>` or a checkbox group keeps only
  the last value and a JSON body reads as one garbage key; route order is the
  composition root's — an unmarked route declared before a marked route whose
  path can also match the same request answers it, with no authentication run;
  a route always answers `200` on success, so `HX-Redirect`, `HX-Trigger`,
  `HX-Retarget` and `HX-Reswap` are unreachable and a route cannot answer its
  own `404` or `422`; and every `200` carries `Cache-Control: no-store`,
  unconditional, since the package has no way to know a route's output is safe
  for a shared cache to keep.

- a38697e: The authentication walk and the socket half are reusable by a second answerer.

  `resolvePrincipal(requirements, authenticators, headers)` is the walk oRPC's
  `principalMiddleware` used to hold — requirements in declared order, the scope
  comparison, the grant brand test — answering an `AsyncResult` instead of
  calling oRPC's `next()`. `principalMiddleware` is now the oRPC adapter over it.
  A second protocol therefore shares one scope check rather than copying it.

  `httpServer(options)` is the socket, runtime and configuration with **no**
  answerer; `http(options)` is `httpServer(options)` plus `orpc(options)` and is
  unchanged in both behaviour and signature. This is what makes a graph serving
  only fragments expressible: it would otherwise have had to compose `http()`
  and declare an oRPC router it does not have.

  `UnderScoped` is exported: the `403` case, distinct from `Unauthenticated`'s
  `401`. It was already tracked inside the walk and collapsed at the end.

- 06ba8c7: `HttpHandler` is a set port, so HTTP can carry more than one protocol.

  It was a single function, and its own TSDoc said why: "there is one way to
  answer HTTP here, oRPC, so nothing outside this package provides or names it."
  That was true of the package and is no longer the intent — GraphQL and htmx
  fragments are coming, and neither is an oRPC procedure.

  ```ts
  type HttpAnswerer = {
    readonly prefix: `/${string}`;
    readonly handle: (request, response, signal) => PromiseLike<unknown>;
  };
  ```

  Every protocol served in the process contributes one member, and the runtime
  routes each request to the one whose prefix matches **longest**. `/rpc` owns
  `/rpc` and everything under it; a `/` fragment answerer takes the rest.

  ## Why routing rather than a chain

  A graph holds exactly one runtime (thesis #1), so several protocols cannot be
  several runtimes — they are several answerers under one. The open question was
  how a request finds its answerer. A chain of "answer or decline" would have
  made ordering a property of provider registration across modules, visible in no
  single line, and would have needed the matched signal the port deliberately
  discards. Longest-prefix routing needs neither: nesting is the expected shape,
  so there is nothing to order.

  - A mount point is a **path segment**, not a string prefix — `/rpc` does not
    own `/rpcx`.
  - A trailing slash is the same mount, so `/rpc` and `/rpc/` collide, and two
    answerers on one mount is a `RuntimeStartFailed` at `listen` rather than a
    coin toss.
  - A path no mount covers is the runtime's own `404`, written before any
    answerer is consulted. A path a mount does cover, whose answerer declines, is
    the same `404` it always was — oRPC's behaviour is unchanged.

  ## What a composition root has to change

  **`HttpRuntime` now resolves `HttpHandler`**, because a member contributed by a
  sibling module is not visible from inside the starter's own — `resolves` is the
  kernel's existing mechanism for what a runtime reads out of the application
  context. So the root must export it:

  ```ts
  Module("OrderApi")({ imports: [http()], exports: [HttpRuntime, HttpHandler] });
  ```

  `HttpModule` adds it for you, and `start`'s `UNSATISFIED RUNTIME PORTS` names
  the port when a hand-written root forgets — that arm had no shipped starter
  declaring anything until now.

  `HttpHandler` is exported from the package for the first time, since a second
  protocol's package has to name it.

  ## An answerer outside a contract is public

  `@btravstack/contract`'s marker is what says which scheme protects an oRPC
  procedure. A GraphQL operation or an HTML fragment has no such statement, so
  its routes are public unless the answerer brings authentication of its own —
  exactly as an unmarked procedure is public, and with the same absence of a gate
  for "you forgot". What the common way across protocols should be is #179's
  question, and is deliberately not answered here.

- 6b6149a: `openApiDocument` answers through the Result channel, with options typed by
  the library.

  It returned a bare `Promise<OpenApiDocument>` — the one async surface in the
  family outside the documented exceptions — so a generator rejection escaped
  as a raw rejection with no defect channel. It now returns
  `AsyncResult<OpenApiDocument, never>`: async, and cannot fail, with a
  generator fault arriving as a defect. Extraction is `.get()`:

  ```ts
  const document = (await openApiDocument(contract, options)).get();
  ```

  `base` and `securitySchemes` were `Record<string, unknown>` bags — the
  untyped-passthrough shape this family bans, under which a key the generator
  ignores was silently inert. `base` is now `Partial<OpenApiDocument>` and
  `securitySchemes` the new `OpenApiSecuritySchemes` export, the document's own
  `components.securitySchemes` shape, so a wrong key is a type error.

- e749953: `HttpController` and `HttpRouter` are renamed `OrpcController` and `OrpcRouter`.

  A name is qualified by the half it implements — the rule that made the package
  `http-server` rather than `http`, applied one level down. `HttpHandler` became a
  set port carrying several protocols, and the oRPC pieces were the only ones
  still claiming the umbrella: the answerer factories were already `orpc()` and
  `htmx()`, and the htmx pieces were already `HtmxGet`/`HtmxPost`/`HtmxFragments`,
  while the oRPC pieces read as the transport's own. `HttpRouterPort` held an
  oRPC `Router` — the HTTP router is `HttpHandler`, which routes each request to
  the answerer whose prefix matches longest.

  The line the rename draws: `Http*` is the **transport** — `HttpRuntime`,
  `HttpModule`, `HttpConfig`, `HttpHandler`, `defineHttp`, `http()`, all
  unchanged — and a protocol prefix is **one answerer's pieces**,
  `OrpcController`/`OrpcRouter` beside `HtmxGet`/`HtmxPost`/`HtmxFragments`, and
  whatever GraphQL brings next.

  Migration is two identifiers, including the di port id `"HttpRouter"` and the
  controller port-id prefix `"HttpController:"`, which become `"OrpcRouter"` and
  `"OrpcController:"`:

  ```text
  api.HttpController(contract, path)  →  api.OrpcController(contract, path)
  api.HttpRouter(contract)([…])       →  api.OrpcRouter(contract)([…])
  HttpRouterPort                      →  OrpcRouterPort
  ControllerKeyOf / ControllerPortOf  →  unchanged
  ```

  The `"UNCOVERED CONTROLLERS — …"` and `"OVERLAPPING CONTROLLERS — …"` gate
  markers are unchanged: only the `Http` prefix was the lie, "controller" was
  never one.

- e34d7a8: htmx fragments: the contract kind is deleted, routes declare themselves.

  `defineFragments`, `FragmentRoute`, `FragmentsContract` and
  `api.HtmxController(fragments, key)` are gone. A contract earns a package
  when a client consumes it — an oRPC procedure gets one because `@orpc/client`
  reads it to build a typed call. A fragment has no client: a browser navigates
  and htmx swaps the response in, so there was never a consumer for the shape
  to serve.

  `api.HtmxGet(path, options?)` and `api.HtmxPost(path, options?)` mint a route
  straight from its path, `options.requires` typed exactly as an oRPC
  procedure's mark; `HtmxPost` also takes `options.input`, the Standard Schema
  that validates the decoded form body (`GET` has no `input` field at all).
  `api.HtmxFragments([piece, …])` composes an array of them, keyed by index
  rather than a contract's key space.

  Two gaps the contract shape carried are closed by this shape rather than
  patched: an ungrantable scope on `requires` now fails the same
  `"UNGRANTABLE SCOPE"` compile-time check an oRPC contract gets, checked at
  each route's own mint instead of only at runtime (#184) — narrowly: the gate
  fires on the literal `requires` given at the mint, and a value first widened
  to `Requirements`, or a route record hand-built without the factories,
  bypasses it and falls back to the runtime walk, a `403` rather than an
  admission; and a piece minted over a marked route composed under an
  unrelated unmarked slot has no second contract instantiation left to
  construct it from, so that hole closes by construction rather than by a new
  gate (#185).

### Patch Changes

- Updated dependencies [5783819]
- Updated dependencies [525ab53]
- Updated dependencies [a38697e]
- Updated dependencies [06ba8c7]
- Updated dependencies [e749953]
- Updated dependencies [e34d7a8]
  - @btravstack/core@0.8.0
  - @btravstack/config@0.8.0
  - @btravstack/contract@0.8.0
  - @btravstack/di@0.8.0

## 0.7.0

### Minor Changes

- 419a9d5: CORS, body limits and response compression are options on `http()` and
  `HttpModule` rather than `plugins` lines — and every framework scalar a
  deployment could reasonably vary is now a configuration field, pinned by its
  option.

  ```ts
  export const OrderApi = HttpModule("OrderApi")({
    router: orderRouter,
    cors: { origin: "https://orders.example", credentials: true },
    bodyLimit: 5_000_000,
    compression: true,
  });
  ```

  `true` takes the underlying oRPC plugin's own defaults; a record is that
  plugin's own options type verbatim — `CORSHandlerPluginOptions`,
  `ResponseCompressionHandlerPluginOptions` — never a `Record<string, unknown>`
  bag. `plugins` stays for every oRPC plugin these three do not name.

  ## Eight new variables, each pinned by its option

  The option is what a test or a settled decision fixes; the variable is what a
  deployment sets. `Config.pinned` decides between them per field — explicit
  beats environment beats default — exactly as `PORT` and `HOST` already worked.

  | Variable                                               | Default           | Bound by                                  |
  | ------------------------------------------------------ | ----------------- | ----------------------------------------- |
  | `PRE_DRAIN_DELAY_MS` / `DRAIN_TIMEOUT_MS`              | `5000` / `20000`  | the kernel                                |
  | `HTTP_BODY_LIMIT`                                      | `1048576`         | `http()` — `0` is unbounded               |
  | `HTTP_CORS_ORIGIN`                                     | unset (off)       | `http()` — a comma-separated list, or `*` |
  | `HTTP_COMPRESSION`                                     | `false`           | `http()`                                  |
  | `TEMPORAL_GRACE_PERIOD_MS` / `TEMPORAL_FORCE_AFTER_MS` | `10000` / `15000` | `temporal()`                              |
  | `AMQP_CONNECT_TIMEOUT_MS`                              | `5000`            | `amqp()`                                  |

  The drain timings are the reason this shape matters: they have to agree with
  the pod's `terminationGracePeriodSeconds`, which lives in the manifest — so
  they belong beside it rather than compiled into the image. The same is true of
  a CORS origin, a body limit and Temporal's shutdown budget.

  **Every variable carries its starter's prefix** — `HTTP_`, `TEMPORAL_`, `AMQP_`,
  `STORAGE_S3_` — because several starters share one process, and a bare
  `BODY_LIMIT` is a name the next starter would also want. The exceptions are
  names the ecosystem already owns and a platform injects (`PORT`, `HOST`,
  `DATABASE_URL`, `REDIS_URL`, `SMTP_URL`, `LOG_LEVEL`), plus the kernel's own
  three, since a process has exactly one kernel.

  `@btravstack/config` gains **`Config.boolean`** for the flags: `true`/`false`,
  `1`/`0`, `yes`/`no`, `on`/`off`, case-insensitive. Anything else is an error
  rather than a falsy reading — a deployment that wrote `HTTP_COMPRESSION=enabled`
  meant to turn it on.

  Three things stay composition-time on purpose: a **shape** (`plugins`, a CORS
  record's allowed headers), because an environment carries strings; a **graph
  decision** (`instrumented`), because it changes what is built; and
  `securityHeaders`, because a deployment that can silently turn
  `x-frame-options` off is a footgun the other policies are not.

  ## Consequences
  - `HttpConfig` is `{ port, hostname, bodyLimit, corsOrigin, compression }`,
    `TemporalConfig` gains `{ gracePeriodMs, forceAfterMs }`, and `AmqpConfig`
    gains `{ connectTimeoutMs }`. Anything in the graph may read them.
  - **`AMQP_CONNECT_TIMEOUT_MS` defaults to 5 s where the library defaults to
    30**: thirty seconds is longer than most orchestrators wait before
    restarting the pod, so an unreachable broker is now reported rather than sat
    on.
  - A malformed `PROBE_PORT`, `PRE_DRAIN_DELAY_MS` or `DRAIN_TIMEOUT_MS` is one
    `RuntimeStartFailed` with `runtime: "kernel"` (it was `"probes"`) whose
    `ConfigInvalid` names **every** variable that was wrong — one round trip for
    the operator. A probe _bind_ failure is still `runtime: "probes"`.
  - `HttpOptions`, `TemporalTuning` and `AmqpTuning` are each spelled once and
    intersected into the module sugar's options, which now forwards the whole
    record instead of field by field. An option the sugar forgets to forward can
    no longer exist — which is what this issue was about.

  ## `bodyLimit` defaults on, and the other two default off

  An unbounded body is a trust boundary, where CORS and compression are policy a
  framework guessing is worse than one staying quiet. Over the limit is oRPC's
  `PAYLOAD_TOO_LARGE`, decided on `content-length` when one is sent and while
  streaming otherwise. `bodyLimit: false` — or `BODY_LIMIT=0` — is the previous
  unbounded behaviour.

  `compression` is the **response** half. Request decompression stays a
  `plugins` line: inflating a body before the limit measures it is a decision an
  application should make in the open.

  **CSRF stays a `plugins` line, and the claim was narrowed to say so.**
  `packages/http-server/CLAUDE.md` stated CORS, body limits, compression, CSRF,
  security headers and authentication were all "handler configuration, not a
  middleware slot" while the code shipped that for two of the six. oRPC's CSRF
  protection only bites on a request carrying a `SameSite` cookie, and this
  package configures no cookies, so it becomes an option when they arrive.

### Patch Changes

- Updated dependencies [419a9d5]
  - @btravstack/config@0.7.0
  - @btravstack/contract@0.7.0
  - @btravstack/core@0.7.0
  - @btravstack/di@0.7.0

## 0.6.0

### Minor Changes

- d6c035a: Health checks: a module declares one, the kernel serves them at `/healthz`.

  ```json
  {
    "status": "unhealthy",
    "components": [
      { "name": "cache", "status": "healthy" },
      {
        "name": "database",
        "status": "unhealthy",
        "reason": "connection refused"
      }
    ]
  }
  ```

  `@btravstack/cache`, `@btravstack/storage` and `@btravstack/prisma` each
  contribute a check. An application composing them wires nothing: one unhealthy
  component makes the whole application unhealthy, and the report names every
  component rather than stopping at the first failure.

  **`Port.many`/`Provider.member` are back in `@btravstack/di`.** They were
  removed because an audit found no consumer — true then, and false as soon as a
  second feature wanted the shape. A set port is what lets a starter DECLARE a
  check rather than register one: a registry the kernel handed out would
  type-check whether or not the call was ever made, so a starter that forgot
  would compile and report healthy forever.

  A set port nobody contributed to now resolves to `[]` rather than throwing —
  the behaviour both di reference pages already documented, and which an
  application composing no starter hits immediately.

  **`/healthz` does not gate `/readyz`.** Readiness removes a pod from its
  Service's endpoints, so failing it on a dependency several replicas share takes
  every replica out at once and turns a degraded system into an outage. The
  kernel reports; an operator decides what a `503` there means.

  `@btravstack/mailer` contributes no check: its port offers only `send`, and a
  probe that delivers mail is not a probe. A cheap `verify()` belongs to the SMTP
  adapter, and can be added there without changing this shape.

  `PrismaLike` now requires `$queryRaw` — every generated Prisma client has it,
  and the check needs the server to answer something rather than trusting a
  pooled client's idea of "connected".

- b905a31: A starter offers its OpenTelemetry instrumentation; composing `otel()` registers it.

  `@btravstack/core` declares an `Instrumentations` set port. A package
  contributes a loader, `() => Promise<unknown>`; `@btravstack/observability/otel` loads every
  contribution and hands it to the `NodeSDK`. Composing a starter **declares**
  what can be instrumented, and composing `otel()` is what turns it on — the
  Spring Boot starter shape, in one port.

  `@btravstack/prisma` is the first contributor. Engine tracing used to be
  enabled while the client was built, whether or not an SDK existed; it is now
  offered, so a graph with no `otel()` never loads `@prisma/instrumentation` at
  all.

  **This does not weaken the preload rule.** `@opentelemetry/auto-instrumentations-node/register`
  still has to be preloaded before the libraries it patches are imported, and no
  provider can promise that. The rule was always about instrumentations that
  patch module loading — one whose `enable()` sets a helper the library reads per
  call has no such ordering requirement, and those are what `otel()` registers.

  `load` is async and answers `undefined` rather than failing, because the
  package supplying the instrumentation is an optional peer the consumer may not
  have installed. The contributor logs the skip, since it is the one that knows
  why.

  `otel()` contributes a member of its own that loads nothing — a collector
  depending on a set port nothing provides is an unmet dependency both at plan
  time and in `Needs`, and Guice's `newSetBinder` declares the empty set for the
  same reason.

  `Tracer` leaves `@btravstack/prisma`'s instrumented `needs`. It was there for
  ordering, to get the SDK up before the instrumentation was enabled; the SDK now
  does the registering, so the ordering is inherent. `Meter` still orders the
  client after `otel()`.

### Patch Changes

- Updated dependencies [d6c035a]
- Updated dependencies [1427b48]
- Updated dependencies [b905a31]
  - @btravstack/config@0.6.0
  - @btravstack/contract@0.6.0
  - @btravstack/core@0.6.0
  - @btravstack/di@0.6.0

## 0.5.0

### Minor Changes

- aec5a7a: Remove four pieces of public surface nobody uses.

  **`HasMark<C>` is gone** from `@btravstack/http-server`. It existed for exactly
  one hypothetical consumer — its own TSDoc said so: "exported for tooling over a
  contract — an OpenAPI generator deciding whether to emit `security` at all."
  That generator now exists, and it uses `isAuthenticated` instead, because
  emitting `security` needs the requirements rather than a boolean. Its only other
  references were two type tests asserting `HasMark` against itself.

  **`urlVar` is gone** from `prismaDatabase`. It was added so two databases in one
  application would not collide on `DATABASE_URL`; no application has a second
  database, no spec set it, and the collision it prevented has never happened.

  **The `client` arrow takes only the adapter now**, not `(adapter, url)`. The URL
  was passed for a client that wanted it directly; every documented sample takes
  `(adapter)`. The one place that read it was a spec asserting the URL reached the
  adapter — which now reads it **off the adapter**, a stronger assertion than the
  argument allowed, since it proves the thing that actually reaches Postgres was
  configured.

  **`BootDefaults` and `SubmittedUnit` are no longer exported** from
  `@btravstack/testing`. Both stayed internal types; neither had a consumer
  outside the package, and neither TSDoc named one — which is this repository's
  own bar for a library-facing export.

  Nothing here changes behaviour. Each was flexibility added ahead of a need that
  did not arrive, and three of the four were added within the last week.

- c118a74: Raise the published Node floor to `>=22`, and use `Promise.withResolvers`.

  Node 20 reached end of life on **2026-04-30**. Every line that still receives
  security fixes — 22, 24, 26 — satisfies `>=22`, so this drops a promise rather
  than a supported runtime.

  **The old floor was never provable.** CI runs the dev toolchain, and pnpm 11
  needs `node:sqlite`, which Node 20 does not have — so no job here could ever
  execute the line `>=20` named, and `ci.yml` said so in a comment. The new floor
  sits on the same major as the matrix's `22.22` row, so the promise is exercised.

  The knock-on is `@btravstack/core`'s: `createDeferred` was an eight-line shim
  for a primitive the platform ships as `Promise.withResolvers`, held back only
  by the floor. It is gone, along with `src/deferred.ts`. `Deferred` was never
  exported, so no public surface moves — the only visible change is the
  `engines` field.

  `packages/core` raises its `lib` to `ES2024` for this, alone in the repository
  and commented where it happens; the shared `@btravstack/tsconfig` base stays on
  `ES2023` until a second package needs otherwise.

- 6a36dde: Emit an OpenAPI document from a contract, with the security marker folded in.

  ```ts
  import { openApiDocument } from "@btravstack/http-server/openapi";

  const document = await openApiDocument(contract, {
    base: { info: { title: "Order API", version: "1.0.0" } },
    securitySchemes: { user: { type: "http", scheme: "bearer" } },
  });
  ```

  `@btravstack/contract` has modelled OpenAPI's security semantics exactly for a
  while — AND versus OR, scopes, nearest-mark-wins — and produced no document, so
  the model reached TypeScript and nothing else. This closes that: Swagger UI,
  client codegen for non-TypeScript consumers and API-gateway integration all
  consume a document, not a `.ts` file.

  **It is a fold, not a translation.** `Requirement` is
  `Readonly<Record<string, readonly string[]>>` — byte-identical to OpenAPI's
  `SecurityRequirementObject`, keys within one object AND, separate objects OR.
  The emitted `security` is the marker's own value, reinterpreted nowhere.

  A document from this stack carries **OR and never AND**, because AND cannot be
  expressed a layer earlier: `@btravstack/contract` refuses the multi-key
  requirement OpenAPI reads as AND, since this package would run it as OR.

  `securitySchemes` is yours to supply, because the contract deliberately says
  WHICH schemes protect a route and never what a scheme IS — the same split
  `defineHttp({ authenticators })` makes, one layer out.

  **Nothing serves it**, and that is a decision rather than an omission: a Swagger
  UI bundle inside a transport package would be a runtime dependency for every
  consumer, including those who never ask for a document. An application serves
  the value from a route of its own; `examples/order-api/src/openapi.ts` is the
  recipe, and its spec asserts the real document — including `/orders/export`,
  which carries OR across two schemes and a scope straight out of the application's
  own contract.

  `@orpc/openapi` and `@orpc/json-schema` are **optional peers behind the
  `/openapi` subpath**, so a consumer that never imports it installs neither.

### Patch Changes

- Updated dependencies [b921945]
- Updated dependencies [c118a74]
  - @btravstack/di@0.5.0
  - @btravstack/config@0.5.0
  - @btravstack/contract@0.5.0
  - @btravstack/core@0.5.0

## 0.4.0

### Patch Changes

- @btravstack/config@0.4.0
  - @btravstack/contract@0.4.0
  - @btravstack/core@0.4.0
  - @btravstack/di@0.4.0

## 0.3.0

### Minor Changes

- e8236b2: Let a contract declare that a procedure requires an authenticated caller, and
  give `@btravstack/http-server` what it needs to satisfy that declaration.

  **The contract says which schemes protect a route; the application says what
  each one resolves to.**

  `@btravstack/contract` is a new zero-dependency package holding the marker
  itself, applied to a finished procedure or to a whole record of them. It
  names no identity type at all, so nothing about a server's view of a caller
  reaches a client. It returns the node unchanged — the marker lives in a
  `WeakMap` off `globalThis` and a phantom type key — so a client can import a
  marked contract without pulling in anything that implements it. `IsMarked<T>`
  answers the yes/no at the type level, `isAuthenticated(node)` reads the
  requirements back at runtime. An
  unmarked procedure is public; the marker makes the requirement legible in the
  contract rather than detecting one that was forgotten. Its full shape — the
  curried `authenticated(...requirements)(node)`, scopes and per-procedure
  overrides — is in the _named security schemes_ entry.

  `@btravstack/http-server` resolves the principal before dispatch, through an
  authenticator per scheme. A contract that marks nothing needs none; a marked
  router whose graph provides none carries that scheme's port as an
  unmet need `start` refuses. A marked procedure whose
  authenticator declines is answered `UNAUTHORIZED` before dispatch, with the
  handler never running and no reason reaching the caller — `Unauthenticated`
  carries none, so an authenticator logs why before returning.

  `http()` and `HttpModule` also gain `plugins`, forwarding oRPC handler plugins
  (CORS, body limits, compression, CSRF) straight to `RPCHandler`, and
  `securityHeaders`, applied on the node listener rather than as a plugin so the
  runtime's own `404` is covered too. `plugins` is an honest escape hatch rather
  than a keyhole — an oRPC plugin's `init` can reach the handler's interceptors —
  but the ordinary path is configuration visible at the composition root, not a
  middleware slot for application logic.

- 6f964fa: A module declares what its own providers expect from outside

  `Module(name)({ … })` takes a fourth list, `needs`. A port **this module's own
  providers** read, and that nothing here satisfies, must be named there; anything
  they owe and it does not name is refused at that call, with the port in the
  message:

  ```
  Property '"UNDECLARED NEEDS — name it in `needs`"' is missing in type
    '{ provides: [...]; exports: [...]; }' but required in type
    '{ readonly "UNDECLARED NEEDS — name it in `needs`": Logger; }'.
  ```

  Before this, a need nothing local satisfied simply travelled to whoever
  composed the module, and a composition root could satisfy an imported module's
  dependency without that module ever mentioning it — measured: a slice's
  provider received the root's service while importing nothing at all. A slice
  directory could not be read on its own.

  `needs` is the explicit stand-in for NestJS's `@Global`, which this container
  does not have and now does not need: the port is named, the supplier is not, so
  the slice still composes into any root that answers it.

  **An import's own needs are not the importer's to re-declare.** They are already
  published in the import's type, and the entry point still refuses a root that
  has not discharged them — so the declaration lands on the feature that reads the
  port, once, rather than on every module between it and the root. That is
  `ConfigModule.forFeature`'s shape reached without a global: `DatabaseModule`
  says `needs: [Env]` because it reads `DATABASE_URL`, and the persistence modules
  and slices that import it say nothing.

  `Scope` is exempt — nothing can provide it, and the entry point discharges it.

  The three starter sugars — `HttpModule`, `AmqpModule`, `TemporalModule` — take
  `needs` too and re-declare the gate over their augmented tuples, so a
  composition root written with a sugar is checked exactly like a bare
  `Module(name)`.

  `@btravstack/di` additionally exports `NeedsGate` and `Unmet`, which a package
  offering its own shaped module needs in order to re-declare the gate.

- 9af980d: The compile-time gates name what is missing. `start`'s markers rode a phantom
  rest tuple, whose failure is an arity error — and arity errors never print
  types, so `NO RUNTIME` never reached a reader and TypeScript's related info
  pointed at the wrong fix. They ride the module parameter now.

  `start`, `runMain` and `bootFixture` no longer take the trailing gate argument.
  No production call site passed one; the documented hand-spelled bypass went
  with it, so this is a signature change without a migration.

  The same widening reached the composers: `AmqpHandlers`'s/`TemporalActivities`'s
  `UNCOVERED HANDLERS`/`UNCOVERED ACTIVITIES` marker and `HttpRouter`'s
  `UNDECLARED KEY` marker now say the rule in English and name the missing key,
  where each used to end on a bare `"UNCOVERED HANDLERS"` or `never`.

- a651493: Add `HttpController(contract, path)({ name: Dep }, { sync })` and a composing
  `HttpRouter(contract)([piece, …])` form, so a large API can be split into
  slices that each own one node of the contract tree — a fragment, a nested
  fragment, or a bare procedure — and its implementation. Both come off
  `defineHttp` — see the _named security schemes_ entry.

  A controller is an ordinary di provider on a port minted straight from the
  contract path it serves, with no name to give: the path **is** the port's
  name. The root composes an array of them, exact over the contract's
  procedures — a missing piece, a path the contract does not declare (refused
  at the piece's own mint, not at the router), a piece under the wrong path
  (impossible by construction, since the path rides its own port id), and two
  pieces whose paths nest one inside the other are all compile errors. A
  contract marked at any ancestor of a piece's path types that piece's
  `context.principal`, exactly as `routerOf`'s runtime walk protects it. The
  `HttpRouter(contract)(deps, { sync })` form is unchanged and still right for
  a small API.

  Because a fragment is itself a valid contract, a slice can be served as its
  own process without changing its piece.

- 54de3fa: Let a contract name **which security schemes** a procedure accepts and **which
  scopes** each must grant, and let an application say what each scheme resolves
  to — in one call.

  `@btravstack/contract`'s marker carries OpenAPI's own requirement shape instead
  of a boolean. `authenticated` is now **curried**:
  `authenticated(...requirements)(node)`, where a `Requirement` is
  `Readonly<Record<string, readonly string[]>>` — a scheme name mapped to the
  scopes it must grant, and **exactly one scheme**: a second key does not
  compile, because OpenAPI reads two keys in one requirement as AND while this
  starter walks them as OR, so a requirement copied out of an OpenAPI document
  would silently execute a weaker rule than the one it states. Several
  requirements are **ORed**, tried in declaration order. Applied to a record it is the default for every procedure beneath it;
  applied to a procedure it **replaces** that default for itself — nearest mark
  wins, which is OpenAPI's rule. `isAuthenticated(node)` answers
  `Requirements | undefined` rather than a boolean, `Authenticated<T, R>` and the
  new `RequirementsOf<T>` carry the exact requirements at the type level, and the
  registry is a `WeakMap` under `Symbol.for("@btravstack/contract/requirements")`
  — a new key, so a mismatched copy of the package reads a node as _unmarked_ and
  fails closed rather than calling `.has()` on it and getting an accidentally
  correct answer.

  `@btravstack/http-server` gains **`defineHttp`**, the one door:

  ```ts
  export const api = defineHttp({
    authenticators: { user: userAuth, service: serviceAuth },
  });
  ```

  It hands back `HttpController`, `HttpRouter` and `authenticators`, all typed by
  a scheme registry **inferred from the authenticators** rather than declared a
  second time. Declaring a scheme and implementing it are the same act, so a
  scheme without an authenticator is not a state the API can reach. Hold the
  result as **one binding and never destructure it**: each destructured member
  expands to a type mentioning `@btravstack/contract`'s inaccessible
  `unique symbol` (TS2527), while held whole it collapses to the nameable
  `Http<A>` — so an application writes **no type annotation at all**, which is
  what removed the three hand-written ones the previous shape required.

  **The principal follows the requirements.** A leaf whose requirements name one
  scheme gets the identity **bare** — byte-for-byte what handlers wrote before.
  A leaf naming several gets `{ scheme, identity }`, narrowed with a `switch`
  whose missing arm is a compile error. A public leaf gets `never`, so reading it
  cannot compile.

  **Scopes are declared in the contract and enforced before dispatch.**
  `HttpAuthenticator<P, Scope>()` states a scheme's scope vocabulary, so a
  credential reports what it actually granted through the new
  **`granted(identity, scopes)`** (`Granted<P, Scope>` is `P` bare when there is
  no vocabulary, and the branded `Grant<P, Scope>` when there is one) and the
  starter compares it against what the endpoint declared: a valid credential lacking a required scope is **`403`**,
  no valid credential at all is **`401`**, and neither carries a message. A
  `Defect` from an authenticator short-circuits rather than falling through to
  the next scheme — a broken verifier must not promote every caller. `granted()`
  is **mandatory rather than advisory**: the type parameter is erased at
  runtime, so the module-private symbol it stamps is the only sound way the
  starter can tell a scoped answer from an identity that merely carries a
  `scopes` field — the ordinary JWT-claims shape, which a structural test read
  as the scoped answer and handed the handler `undefined`.

  A router now declares **one di dependency per scheme its contract names**, on a
  port whose id carries the scheme name (`HttpAuthenticator:user`), so a missing
  authenticator is di's own unmet need naming that port. `HttpModule` wires the
  authenticator providers itself, off the router that carries them.

  **Breaking.** The top-level `HttpRouter` export is gone — it comes off
  `defineHttp` now, because that is where the registry that types it is stated;
  so do `HttpController` and `HttpAuthenticator`'s applied form. Also removed:
  `httpAuth`, `HttpAuth`, `HttpControllerOf`, `HttpRouterOf`,
  `HttpAuthenticatorOf`, `AuthenticatorPort`, `noAuthenticator`, the
  `HttpModuleOptions.authenticator` option and the router/authenticator identity
  comparison it carried. `authenticated(node)` must become
  `authenticated({ scheme: [] })(node)`.

  **Not modelled, deliberately.** AND within one requirement — a requirement
  names one scheme, because requiring two credentials at once would put a record
  rather than an identity on the handler; a composite scheme models it where it
  is genuinely needed. And OpenAPI document metadata (`type: http`,
  `bearerFormat`, an OAuth flow), which belongs beside the contract rather than
  in this factory.

- 4bc4669: The traces-and-metrics half of observability ships, as the deferred design
  prescribed. `@btravstack/observability/otel` — with `@opentelemetry/api` and
  `@opentelemetry/sdk-node` as optional peers, the `pino` protocol — exports
  `Tracer` and `Meter` ports over a `NodeSDK` held as a resourceful provider
  whose `release` flushes (a lost flush is a `teardownError` and exit `2`,
  never silence), and `UnitSpanModule`, a `StartOptions.unit` module opening a
  span per kernel unit with the ambient record's `unitId`/`traceId`/`tenantId`
  as attributes. Configuration is the SDK's own `OTEL_*` conventions — no
  config slice. Inbound, `@btravstack/http-server` and `@btravstack/amqp-worker` honour a
  W3C `traceparent` (trace-id field only, outranking `x-request-id` and
  `messageId`); `@btravstack/temporal-worker` deliberately keeps the workflow id as
  its correlation.
- b8fdee9: The `Unmet` type is gone from `@btravstack/di`

  Its documented purpose — a shaped module re-declaring the gates with it — was
  impossible to serve: declaration emit keeps the alias unreduced, and the
  unreduced form names imported modules' internal ports (TS2883 on the first
  consumer that exports a composition root), which is why every in-repo sugar
  already inlined the computation instead. Inline it; `NeedsGate` is unchanged
  and still exported.

  Internal trims alongside, none of them surface: `@btravstack/http-server` no longer
  memoises scheme ports (di resolves by id, so a fresh class per call is the same
  lookup — measured), and `HasMark`, `authenticatorPort` and `Http.authenticators`
  now carry TSDoc naming the external consumer each exists for, so their lack of
  an in-repo caller stops reading as dead surface.

- d5be140: `Runtime.needs` is `Runtime.resolves`

  Two different `needs` in one framework was one too many. di's `Module` has a
  `needs` — what a composition root supplies it — and the kernel's `Runtime` had
  one too, meaning something else entirely: the ports the runtime reads back out
  of the built application context. They never appear in the same object, which
  is exactly why the collision was easy to miss and easy to misread.

  ```ts
  const runtime: Runtime<typeof Clock> = {
    name: "ticker",
    resolves: [Clock],
    start: (host) => OkAsync(serving),
  };
  ```

  The type parameter is `Resolves` rather than `Needs` throughout —
  `Runtime<Resolves, Info>`, `RuntimeHost<Resolves>`, `RunUnit<Resolves>` — and
  `start`'s gate sentence follows:
  `"UNSATISFIED RUNTIME PORTS — the runtime resolves a port the module does not export"`.

  Every shipped runtime declares `resolves: []`, so an application that composes
  `http()` / `temporal()` / `amqp()` and never writes a runtime by hand is
  unaffected. A **hand-rolled** runtime renames one field.

  The array is still never read at run time — it exists so `Resolves` is
  inferable from the value, and `start`'s gate checks it against the module's
  exports.

- 3bf4036: A contract may name a scope only if its scheme can grant it

  `HttpRouter(contract)` now refuses a contract declaring a scope outside the
  vocabulary its scheme's authenticator was minted with, and the diagnostic ends
  on the offending scope:

  ```
  Property '"UNGRANTABLE SCOPE — its scheme's authenticator cannot grant it"' is
    missing in type 'Authenticated<…, [{ user: ["order:export"] }]>' but required
    in type '{ readonly "UNGRANTABLE SCOPE — …": "order:export"; }'
  ```

  Before this, nothing tied a contract's scope **strings** to what a scheme could
  actually grant. A typo — or a scope asked of a scheme declared with no
  vocabulary at all — compiled, passed every check, and then refused every caller
  on that route with a permanent `403` and no diagnostic anywhere.

  A requirement naming no scopes costs nothing, which is the common case. The
  check is the sibling of the scheme-**name** check di already performs by leaving
  an unknown scheme's port unmet.

- e0c567b: **Renamed.** `@btravstack/http` → `@btravstack/http-server`,
  `@btravstack/temporal` → `@btravstack/temporal-worker`, and
  `@btravstack/amqp` → `@btravstack/amqp-worker`.

  Each package claimed a whole transport and delivered the serving half of it:
  the calling half is `@orpc/client`, `@temporal-contract/client` and
  `@amqp-contract/client` today, and will be a `-client` package in this family
  later. Qualifying the name now reserves that space and matches the neighbours,
  which qualify both sides (`@orpc/server` / `@orpc/client`).

  "worker" rather than a uniform `-server` because it is Temporal's and AMQP's
  own word — and because `temporal-server` already means the Temporal Service
  itself.

  To migrate: change the specifier. Nothing else moved — no export was renamed,
  added or removed.

  ```diff
  -import { HttpModule } from "@btravstack/http";
  +import { HttpModule } from "@btravstack/http-server";
  ```

### Patch Changes

- 4499df1: A comment earns its line, or it goes

  A quarter of the TypeScript in this repository was comment, and one line in ten
  an inline essay — so a reader looking for the code had to skim past the reasons
  for it. `CLAUDE.md`'s "comment density: sparse" bullet now carries a test: a
  comment earns its line only if it guards a specific line against a plausible
  "simplification", states a symbol's contract as TSDoc, is a directive with a
  reason, or is a `GIVEN`/`WHEN`/`THEN` marker.

  No API changes. What consumers see is the TSDoc these packages ship in their
  declarations: shorter, and stating each symbol's contract rather than the
  history behind it, which lives in the repository and on the documentation site.

- fc38b9a: The README samples compile again — and now cannot stop. Every `ts` fence in
  the package READMEs, the root README and the documentation site is extracted
  into generated type-test modules and compiled by `pnpm typecheck`. The sweep
  that built the gate fixed the drift it found: the amqp and temporal READMEs'
  two-argument `execute` from before the branded tenant, a wrong consumer key,
  a missing error-triage arm, and the pre-`defineHttp` router spelling in the
  root README.
- 758c539: Each runtime README carries an `## Options` index: one line per option —
  `connectionOptions`, `defaultConsumerOptions` and `connectTimeoutMs` were
  documented nowhere an npm consumer could see — with the reference page as
  the one detailed home for defaults and reasoning.
- 31f70f7: The repository is `btravstack/btravstack`, so every package's `homepage`,
  `bugs.url` and `repository.url` points there. GitHub redirects the old slug, so
  nothing was broken — but published metadata that names a repository should name
  the one it lives in.
- 65f022f: Refuse a contract key containing a literal dot, at compile time, instead of
  serving it as a 404.

  A piece's path is joined and split on `.`, so `nest` could not tell a path
  **separator** from a dot **inside** one contract key. A contract keyed
  `{ "a.b": oc }` therefore minted a piece at `"a.b"`, passed coverage, rebuilt
  as `{ a: { b: fn } }`, and was then discarded by `routerOf`'s stray-key drop —
  a fully green compile and a route that 404s, which is the failure class this
  stack exists to delete rather than document.

  Both ends are closed now. `ControllerKeyOf` drops dotted keys at **every**
  level, so such a piece is never mintable; and `HttpRouter(contract)([...])`
  refuses a contract whose **top** level carries one against
  `"UNSLICEABLE CONTRACT KEY — …"`. That marker is reported ahead of
  `"UNCOVERED CONTROLLERS — …"` deliberately: _no piece can name this_ is a
  different fact from _no piece did_, and only the first one tells you the array
  form is the wrong tool. The sentence points at the `(deps, arm)` form, which
  splits nothing and serves such a contract correctly — the escape hatch is
  real and stays open.

  Only the **top** level is fatal. A piece minted at a dotted key's parent hands
  its implementation record to `routerOf` whole, and that walk splits paths,
  never the keys underneath them — so `{ v1: { "a.b": oc } }` still composes
  from a piece at `"v1"`, and the gate does not over-reach onto it.

- Updated dependencies [e8236b2]
- Updated dependencies [4499df1]
- Updated dependencies [6f964fa]
- Updated dependencies [76f58c4]
- Updated dependencies [41aa1fb]
- Updated dependencies [fc38b9a]
- Updated dependencies [9af980d]
- Updated dependencies [ccdcc32]
- Updated dependencies [54de3fa]
- Updated dependencies [82579e8]
- Updated dependencies [f615282]
- Updated dependencies [b8fdee9]
- Updated dependencies [31f70f7]
- Updated dependencies [d5be140]
- Updated dependencies [3bf4036]
- Updated dependencies [74621a1]
  - @btravstack/contract@0.3.0
  - @btravstack/di@0.3.0
  - @btravstack/config@0.3.0
  - @btravstack/core@0.3.0

## 0.2.0

### Minor Changes

- f133934: **Configuration, the twelve-factor way, in its own package.** `@btravstack/config`
  exports `Env` — the environment as a port, which `@btravstack/core` provides to
  every graph `start` boots (`process.env`, or `StartOptions.env` for a test) —
  and `Config`:
  `Config.string/integer/port(variable, { default?, min?, max? })` fields,
  `Config.object({...})` composing them into a Standard Schema over the
  environment (any other Standard Schema, a `zod` object over the raw variables
  for instance, is accepted too), and `Config.provider(Port)(schema)` binding a
  port from `Env` — a modeled `ConfigInvalid` naming every offending variable
  when the environment is wrong, which `runMain` maps to sysexits(3)'s
  `EX_CONFIG` (78) rather than the generic startup `1`. The kernel binds its own
  `PROBE_PORT` the same way (default `9000`; `probes` still overrides), and a
  startup failure of any kind is now reported as a `startFailed` kernel event
  before `stopping`, so a bad environment is named on stderr instead of exiting
  silently. An empty or blank variable is an error, never an absent one; `PORT=0`
  stays expressible.

  `@btravstack/http-server` becomes a starter: `http()` provides
  `HttpRuntime` and `HttpConfig`, bound from `PORT` (default `3000`) and `HOST`
  (default `0.0.0.0`) unless pinned (`http({ port: 0 })` for a test —
  explicit beats environment beats default, per field, through
  `Config.pinned(value, field)`; a pinned field reads nothing from the
  environment, and the module's declared `Env` need and `ConfigInvalid` stay
  whatever is pinned). `RuntimeNeedsGate` is renamed `StartGate`, since it now
  also states `NO RUNTIME`.

  `Config.provider("Name")(schema)` — the name form — mints the port (its
  service is the schema's output) and returns the provider carrying it typed
  (`provider.port`), the shape for a slice that is one application's own; the
  class form `Config.provider(Port)(schema)` stays for a slice that is public
  API another package names. Config is the one sugar that takes a name — several
  config slices per application is normal, and the name is what `ConfigInvalid`
  prints; the starters' `HttpRouter` / `TemporalActivities` / `AmqpHandlers`
  provide the starter's own fixed port and take none.

- ee6c612: **Breaking.** `@btravstack/http-server` is the HTTP starter, and there is one way HTTP
  is answered: **oRPC, over its own node adapter**. `http()` mounts the
  application's router under `prefix` (default `/rpc`) and provides the runtime
  on **`HttpRuntime`** (declared over core's `RuntimePort`, `Runtime<never,
  HttpInfo>` — no `needs`), which the composition root imports and exports so
  `start` finds it. The router is not an option: it is a **provider on the
  starter's own router port** — one id, `Port("HttpRouter")`, framework-owned
  like `HttpConfig`, since a process serves one router as it boots one runtime —
  whose service is a context-free oRPC router built from the use cases its
  procedures call. The starter **needs** that port through di, so a composition
  that imports it without providing a router is refused at `start`, at compile
  time; two router providers in one graph are di's duplicate-provider defect at
  build.

  ```ts
  const orderRouter = HttpRouter(orderContract)([PlaceOrder, FindOrder], {
    sync: (place, find) => ({ orders: { place: …, find: … } }),
  });

  const OrderApi = Module("OrderApi")({
    imports: [ApplicationModule, PersistenceModule, http()],
    provides: [orderRouter],
    exports: [HttpRuntime],
  });
  ```

  `@btravstack/orpc` is folded into this package and no longer exists. `needs`,
  `handler` and `router` are gone from `HttpOptions`; `httpRuntime` is no longer
  exported; the node listener port `HttpHandler` is internal — an application
  provides a router, never a handler, and a handler built per request by the
  `StartOptions.unit` module is gone with it. An unmatched path is declined
  unwritten by oRPC and answered by the runtime's own `404`, and a defect inside
  a procedure is oRPC's own `INTERNAL_SERVER_ERROR`; `Result` → HTTP status
  stays the router's `.result()` triage. `@orpc/server`, `@orpc/contract` and
  `@unthrown/orpc` are peer dependencies — not `hono` or `@hono/node-server`,
  which routed one pattern to oRPC's fetch adapter and are gone.

  **`HttpModule(name)({ router, prefix?, port?, hostname?, imports?, provides?, exports? })`**
  is the way an application declares an HTTP deployment: `Module(name)({...})`
  plus the router **provider**. It imports the starter, provides the router,
  exports `HttpRuntime`, and hands the augmented imports/provides/exports to
  di's own `Module(name)({...})`, whose return type is the sugar's — sugar over
  the same primitives, nothing new for the kernel or the gates. `router` is a
  plain `Provider` on the starter's router port, which is what `HttpRouter`
  returns. `http()` stays exported as the primitive it delegates to.

  `HttpRouter(contract)(deps, { sync })` — contract-first: `sync` returns a
  record shaped like the contract whose leaves are plain `Result`-returning
  functions (the `.result()` handler `@unthrown/orpc` gives an implementer),
  typed by the contract at the call; `implement`, `os.…`, `.result(...)` and
  `os.router(...)` are done for you. It is di's own `Provider(port)` on the
  starter's router port — no name to give, no class line — returning the
  provider with the port typed (`orderRouter.port`, di's
  `PortClassOf<"HttpRouter", Router<…>>`) for a hand-declared provider or a
  type test; `HttpModule({ router: orderRouter })` takes it from there.
  `@orpc/contract` and `@unthrown/orpc` join the peers.

- 2f1974e: The HTTP runtime for `@btravstack/core`.

  `httpRuntime({ port, needs, handler })` owns an HTTP server's lifecycle and
  nothing else: it binds (publishing the real port on `Serving.info`, so
  `port: 0` is usable), opens one kernel unit per request, drains by genuinely
  refusing new work, and stops by destroying what is left.

  Its guarantee is that every request produces exactly one completed response,
  and the unit stays open until that response is on the wire — which makes the
  kernel's least-checkable contract structural rather than documented. Routing,
  middleware and `Result` → HTTP status are deliberately not included: bring an
  oRPC router (see the starter entry below).

### Patch Changes

- d3564a9: Two consequences of the kernel's new `StartOptions.unit`. A unit whose work
  begins after its response has already closed — a client that hung up during a
  slow per-request build — now settles at once instead of waiting for a `'close'`
  event that already fired, which held the unit open for the process lifetime.
  And a defect that never reaches the handler's promise — a synchronous throw, or
  a unit provider that failed to build — now answers `500` when no headers are
  out, rather than only resetting the connection.
- Updated dependencies [f133934]
- Updated dependencies [9ca73c5]
- Updated dependencies [ba815e4]
- Updated dependencies [38d7cd5]
- Updated dependencies [4fa693c]
- Updated dependencies [b56501f]
- Updated dependencies [e616e23]
- Updated dependencies [5a271c0]
- Updated dependencies [72b8fbd]
- Updated dependencies [e950473]
- Updated dependencies [068399d]
  - @btravstack/config@0.2.0
  - @btravstack/core@0.2.0
  - @btravstack/di@0.2.0
