# @btravstack/orpc-server

## 0.64.1

### Patch Changes

- @btravstack/config@0.64.1
  - @btravstack/contract@0.64.1
  - @btravstack/core@0.64.1
  - @btravstack/di@0.64.1
  - @btravstack/htmx-server@0.64.1
  - @btravstack/http-server@0.64.1

## 0.64.0

### Patch Changes

- @btravstack/config@0.64.0
  - @btravstack/contract@0.64.0
  - @btravstack/core@0.64.0
  - @btravstack/di@0.64.0
  - @btravstack/htmx-server@0.64.0
  - @btravstack/http-server@0.64.0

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
  - @btravstack/htmx-server@0.63.0
  - @btravstack/http-server@0.63.0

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
  - @btravstack/http-server@0.62.1
  - @btravstack/contract@0.62.1
  - @btravstack/config@0.62.1
  - @btravstack/htmx-server@0.62.1
  - @btravstack/di@0.62.1

## 0.62.0

### Patch Changes

- @btravstack/http-server@0.62.0
  - @btravstack/config@0.62.0
  - @btravstack/contract@0.62.0
  - @btravstack/core@0.62.0
  - @btravstack/di@0.62.0
  - @btravstack/htmx-server@0.62.0

## 0.61.0

### Patch Changes

- d535f0a: Load against current oRPC betas. `@orpc/contract@2.0.0-beta.46` replaced
  `getAsyncIteratorObjectSchemaDetails` with `getAsyncIteratorObjectSchemasDetails`,
  so every entry point failed to import under the `^2.0.0-beta.28` peer range a
  package manager resolved to the newest beta (#746). The answerer now uses the
  new export, and its `@orpc/*` peers start at `2.0.0-beta.46`.

  That floor changes one wire status: oRPC answers an error code outside its
  standard map with `DEFAULT_ERROR_STATUS`, which is `400` since `beta.45` and was
  `500`. A custom refusal such as `INVALID_QUANTITY` now reaches the RPC wire as
  a `400`, and an undeclared custom code is no longer reported to `Observers` as
  a defect.

- @btravstack/http-server@0.61.0
  - @btravstack/config@0.61.0
  - @btravstack/contract@0.61.0
  - @btravstack/core@0.61.0
  - @btravstack/di@0.61.0
  - @btravstack/htmx-server@0.61.0

## 0.60.0

### Patch Changes

- Updated dependencies [f2317a3]
  - @btravstack/http-server@0.60.0
  - @btravstack/htmx-server@0.60.0
  - @btravstack/config@0.60.0
  - @btravstack/contract@0.60.0
  - @btravstack/core@0.60.0
  - @btravstack/di@0.60.0

## 0.59.0

### Patch Changes

- Updated dependencies [e5da1f6]
  - @btravstack/http-server@0.59.0
  - @btravstack/htmx-server@0.59.0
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
  - @btravstack/htmx-server@0.58.0
  - @btravstack/http-server@0.58.0

## 0.57.0

### Patch Changes

- @btravstack/config@0.57.0
  - @btravstack/contract@0.57.0
  - @btravstack/core@0.57.0
  - @btravstack/di@0.57.0
  - @btravstack/htmx-server@0.57.0
  - @btravstack/http-server@0.57.0

## 0.56.1

### Patch Changes

- 76b093b: Preserve root Zod void and undefined schemas without checks as no-content
  OpenAPI inputs and outputs. Keep conversion defects from refined roots,
  optional native values and generic Standard JSON Schema implementations.
  Existing codec wire schemas and optional/defaulted JSON bodies retain their
  conversion behavior.
- @btravstack/http-server@0.56.1
  - @btravstack/config@0.56.1
  - @btravstack/contract@0.56.1
  - @btravstack/core@0.56.1
  - @btravstack/di@0.56.1
  - @btravstack/htmx-server@0.56.1

## 0.56.0

### Patch Changes

- 88338ac: Publish Entity.codec's encoded wire schema in nested JSON Schema and OpenAPI contracts while retaining native domain validation. Preserve underlying schema conversion diagnostics and refuse incomplete OpenAPI documents.
- Updated dependencies [88338ac]
- Updated dependencies [88338ac]
  - @btravstack/http-server@0.56.0
  - @btravstack/core@0.56.0
  - @btravstack/htmx-server@0.56.0
  - @btravstack/config@0.56.0
  - @btravstack/contract@0.56.0
  - @btravstack/di@0.56.0

## 0.55.1

### Patch Changes

- Updated dependencies [152f99d]
  - @btravstack/http-server@0.55.1
  - @btravstack/htmx-server@0.55.1
  - @btravstack/config@0.55.1
  - @btravstack/contract@0.55.1
  - @btravstack/core@0.55.1
  - @btravstack/di@0.55.1

## 0.55.0

### Patch Changes

- Updated dependencies [3acdfa5]
- Updated dependencies [3acdfa5]
  - @btravstack/http-server@0.55.0
  - @btravstack/core@0.55.0
  - @btravstack/htmx-server@0.55.0
  - @btravstack/config@0.55.0
  - @btravstack/contract@0.55.0
  - @btravstack/di@0.55.0

## 0.54.0

### Patch Changes

- Updated dependencies [bd3bbb2]
  - @btravstack/http-server@0.54.0
  - @btravstack/htmx-server@0.54.0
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
  - @btravstack/htmx-server@0.53.0
  - @btravstack/http-server@0.53.0

## 0.52.0

### Patch Changes

- @btravstack/config@0.52.0
  - @btravstack/contract@0.52.0
  - @btravstack/core@0.52.0
  - @btravstack/di@0.52.0
  - @btravstack/htmx-server@0.52.0
  - @btravstack/http-server@0.52.0

## 0.51.0

### Patch Changes

- @btravstack/config@0.51.0
  - @btravstack/contract@0.51.0
  - @btravstack/core@0.51.0
  - @btravstack/di@0.51.0
  - @btravstack/htmx-server@0.51.0
  - @btravstack/http-server@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [777ca82]
  - @btravstack/contract@0.50.0
  - @btravstack/htmx-server@0.50.0
  - @btravstack/http-server@0.50.0
  - @btravstack/config@0.50.0
  - @btravstack/core@0.50.0
  - @btravstack/di@0.50.0

## 0.49.0

### Patch Changes

- @btravstack/config@0.49.0
  - @btravstack/contract@0.49.0
  - @btravstack/core@0.49.0
  - @btravstack/di@0.49.0
  - @btravstack/htmx-server@0.49.0
  - @btravstack/http-server@0.49.0

## 0.48.1

### Patch Changes

- @btravstack/config@0.48.1
  - @btravstack/contract@0.48.1
  - @btravstack/core@0.48.1
  - @btravstack/di@0.48.1
  - @btravstack/htmx-server@0.48.1
  - @btravstack/http-server@0.48.1

## 0.48.0

### Minor Changes

- d24f983: Expose immutable HTTP request metadata to request-scoped providers and retain the native request, unit host and cancellation signal in typed oRPC controller contexts. Seed the same metadata for RPC, OpenAPI, htmx, GraphQL and MCP request units.

### Patch Changes

- Updated dependencies [d24f983]
  - @btravstack/http-server@0.48.0
  - @btravstack/htmx-server@0.48.0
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
  - @btravstack/htmx-server@0.47.0
  - @btravstack/http-server@0.47.0

## 0.46.0

### Minor Changes

- 4d91402: Model authentication dependency outages as AuthenticatorUnavailable and answer 503 across HTTP answerers. Add openApiDocumentRoute to publish a supplied OpenAPI document at an exact public path.

### Patch Changes

- Updated dependencies [4d91402]
- Updated dependencies [660e817]
  - @btravstack/http-server@0.46.0
  - @btravstack/htmx-server@0.46.0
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
  - @btravstack/htmx-server@0.45.1
  - @btravstack/http-server@0.45.1

## 0.45.0

### Patch Changes

- @btravstack/config@0.45.0
  - @btravstack/contract@0.45.0
  - @btravstack/core@0.45.0
  - @btravstack/di@0.45.0
  - @btravstack/htmx-server@0.45.0
  - @btravstack/http-server@0.45.0

## 0.44.1

### Patch Changes

- @btravstack/config@0.44.1
  - @btravstack/contract@0.44.1
  - @btravstack/core@0.44.1
  - @btravstack/di@0.44.1
  - @btravstack/htmx-server@0.44.1
  - @btravstack/http-server@0.44.1

## 0.44.0

### Minor Changes

- 61efe53: **Breaking: `orpc()` no longer serves a procedure whose OpenAPI route streams a body.** A procedure declaring `requestBodyHint: "octet-stream"` or `responseBodyHint: "octet-stream"` now answers `404` over `/rpc` before its handler runs, as an unknown procedure does. `openApiRoutes()` keeps serving it, and a streamed request body stays under `streamBodyLimit`. Declare `responseBodyHint: "octet-stream"` on a download route. An RPC answer that still carries a `ReadableStream` (in its objects, arrays, maps or sets), from a download that does not declare the hint, has the stream's cancellation started and answers `500` at once, reported to `Observers` as a defect. A locked stream cannot be cancelled and is reported as a defect of its own. It used to answer `{}`, leaving the stream unread and uncancelled. The typed RPC client still lists these procedures, so call them on their OpenAPI route.

### Patch Changes

- Updated dependencies [5dcf450]
- Updated dependencies [0fcf5fa]
  - @btravstack/http-server@0.44.0
  - @btravstack/htmx-server@0.44.0
  - @btravstack/config@0.44.0
  - @btravstack/contract@0.44.0
  - @btravstack/core@0.44.0
  - @btravstack/di@0.44.0

## 0.43.0

### Minor Changes

- 2e3662b: **Breaking: `HttpConfig` gains a required `streamBodyLimit` field.** A graph that provides `HttpConfig` by hand must add it; one bound by `HttpModule`, `GraphqlModule` or `http()` needs no change. `OrpcOptions.plugins` is now `StandardHandlerPlugin[]` from `@orpc/server/standard`, since oRPC removed adapter plugins in `2.0.0-beta.37`.

  Stream a body a route reads as a stream, under its own limit. An OpenAPI route declaring `openapi({ inputStructure: "detailed", requestBodyHint: "octet-stream" })` gets `input.body` as a `ReadableStream` while the client is still sending, bounded by the new `streamBodyLimit` option (`HTTP_STREAM_BODY_LIMIT`, default 1 GiB; `false` or `0` is unbounded) instead of `bodyLimit`. A declared `content-length` over the limit answers `413` before reading; a body that passes it errors its stream with `PAYLOAD_TOO_LARGE` and the request answers `413`, whatever the handler made of the error. Every other body keeps `bodyLimit` (`HTTP_BODY_LIMIT`) exactly as before, measured after request decompression. The catalog moves to oRPC `2.0.0-beta.44`.

### Patch Changes

- Updated dependencies [2e3662b]
  - @btravstack/http-server@0.43.0
  - @btravstack/htmx-server@0.43.0
  - @btravstack/config@0.43.0
  - @btravstack/contract@0.43.0
  - @btravstack/core@0.43.0
  - @btravstack/di@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [b1c37f2]
  - @btravstack/http-server@0.42.0
  - @btravstack/htmx-server@0.42.0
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
  - @btravstack/htmx-server@0.41.0
  - @btravstack/http-server@0.41.0

## 0.40.0

### Patch Changes

- @btravstack/config@0.40.0
  - @btravstack/contract@0.40.0
  - @btravstack/core@0.40.0
  - @btravstack/di@0.40.0
  - @btravstack/htmx-server@0.40.0
  - @btravstack/http-server@0.40.0

## 0.39.1

### Patch Changes

- fa7e85d: Add a literal `namespace` option to `defineHttp` so separate APIs can reuse
  resource names without duplicate-port warnings or ambiguous DI types. The same
  namespace and path reuse one port across contract objects and package copies.
  Router construction rejects duplicate controller paths before composing them.
  Existing unnamed controller IDs, RPC keys and public HTTP paths are unchanged.
- Updated dependencies [1c3e10b]
  - @btravstack/core@0.39.1
  - @btravstack/htmx-server@0.39.1
  - @btravstack/http-server@0.39.1
  - @btravstack/config@0.39.1
  - @btravstack/contract@0.39.1
  - @btravstack/di@0.39.1

## 0.39.0

### Patch Changes

- dfe5898: Challenge verified Bearer credentials missing a route scope with `insufficient_scope`, one sufficient scope alternative and matching protected-resource metadata. Preserve application challenges and keep business, cookie and API-key refusals separate. Custom Bearer authenticators opt in with `bearer: true`.
- Updated dependencies [dfe5898]
  - @btravstack/http-server@0.39.0
  - @btravstack/htmx-server@0.39.0
  - @btravstack/config@0.39.0
  - @btravstack/contract@0.39.0
  - @btravstack/core@0.39.0
  - @btravstack/di@0.39.0

## 0.38.0

### Patch Changes

- Updated dependencies [f1eb578]
  - @btravstack/http-server@0.38.0
  - @btravstack/htmx-server@0.38.0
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
  - @btravstack/htmx-server@0.37.0
  - @btravstack/http-server@0.37.0

## 0.36.0

### Patch Changes

- @btravstack/config@0.36.0
  - @btravstack/contract@0.36.0
  - @btravstack/core@0.36.0
  - @btravstack/di@0.36.0
  - @btravstack/htmx-server@0.36.0
  - @btravstack/http-server@0.36.0

## 0.35.1

### Patch Changes

- Updated dependencies [1c116d0]
  - @btravstack/contract@0.35.1
  - @btravstack/htmx-server@0.35.1
  - @btravstack/http-server@0.35.1
  - @btravstack/config@0.35.1
  - @btravstack/core@0.35.1
  - @btravstack/di@0.35.1

## 0.35.0

### Patch Changes

- @btravstack/config@0.35.0
  - @btravstack/contract@0.35.0
  - @btravstack/core@0.35.0
  - @btravstack/di@0.35.0
  - @btravstack/htmx-server@0.35.0
  - @btravstack/http-server@0.35.0

## 0.34.0

### Patch Changes

- @btravstack/config@0.34.0
  - @btravstack/contract@0.34.0
  - @btravstack/core@0.34.0
  - @btravstack/di@0.34.0
  - @btravstack/htmx-server@0.34.0
  - @btravstack/http-server@0.34.0

## 0.33.0

### Minor Changes

- f5ae34d: Application infrastructure now reaches request and job units with no forwarding. A module's `needs` list is optional: without it, what a module owes is inferred from its providers' `inject` records and its imports, and a root that leaves a port unsupplied is refused at `start`, naming the port. A `needs` list still states and checks an explicit boundary. A unit module reads whatever the application root provides, so the root no longer exports `Logger`, a database client or a configuration port for a unit's sake.

  Two placement rules are now enforced. A unit module that reads `Env` is refused at `start` (`UNIT READS CONFIGURATION — Env is application-scoped`), so configuration is parsed once, at boot. A unit module that provides a port the application scope already provides is refused (at boot for the modules a runtime lists, at the fork otherwise), since each unit would rebuild it; adding a member to one of the application's set ports stays allowed. The migration guide is the new how-to, _Share application infrastructure with units_.

  The bare starters are no longer public. `http` (`@btravstack/orpc-server`), `httpServer` (`@btravstack/http-server`), `amqp` and `temporal` left the packages' entry points, so a deployment root is always `HttpModule`, `GraphqlModule`, `AmqpModule` or `TemporalModule`. Each of those exports its runtime port for `start` to read, so no application writes that export by hand. A root that imported a bare starter becomes the matching module sugar, with the router, handlers or activities passed as its option.

### Patch Changes

- 62f3777: Honor custom HTTP error statuses declared in each procedure's contract error entries on OpenAPI routes and in generated documents. Statuses stay local to the procedure, preserving standard validation and access errors, defect masking, and observation.
- Updated dependencies [f5ae34d]
- Updated dependencies [f690c1c]
  - @btravstack/di@0.33.0
  - @btravstack/core@0.33.0
  - @btravstack/http-server@0.33.0
  - @btravstack/config@0.33.0
  - @btravstack/htmx-server@0.33.0
  - @btravstack/contract@0.33.0

## 0.32.0

### Patch Changes

- Updated dependencies [edbd7a3]
  - @btravstack/core@0.32.0
  - @btravstack/http-server@0.32.0
  - @btravstack/htmx-server@0.32.0
  - @btravstack/config@0.32.0
  - @btravstack/contract@0.32.0
  - @btravstack/di@0.32.0

## 0.31.0

### Minor Changes

- 8a8468f: Add GraphqlModule to compose a GraphQL answerer, its authenticators, and its request modules with the HTTP runtime. GraphqlModule and HttpModule automatically expose the runtime ports and available Logger and HealthChecks infrastructure while keeping business exports explicit.

### Patch Changes

- Updated dependencies [9ce7852]
- Updated dependencies [8a8468f]
  - @btravstack/config@0.31.0
  - @btravstack/http-server@0.31.0
  - @btravstack/core@0.31.0
  - @btravstack/htmx-server@0.31.0
  - @btravstack/contract@0.31.0
  - @btravstack/di@0.31.0

## 0.30.1

### Patch Changes

- 42305f6: Accept the released `@unthrown/orpc` 0.4.2 bridge while retaining compatibility
  with 0.2 consumers. Validate the workspace against unthrown 5.12.1, the fixed
  oRPC and Pothos bridges, and oRPC 2.0.0-beta.34.
  Use the OpenAPI generator's own base-document parameter type so the newer
  beta's versioned document return type does not break options forwarded to it.
  Preserve origin reflection for enabled CORS and reconcile Result clients
  against the caller's contract when using the released bridge.
- @btravstack/config@0.30.1
  - @btravstack/contract@0.30.1
  - @btravstack/core@0.30.1
  - @btravstack/di@0.30.1
  - @btravstack/htmx-server@0.30.1
  - @btravstack/http-server@0.30.1

## 0.30.0

### Patch Changes

- Updated dependencies [a590301]
  - @btravstack/core@0.30.0
  - @btravstack/htmx-server@0.30.0
  - @btravstack/http-server@0.30.0
  - @btravstack/config@0.30.0
  - @btravstack/contract@0.30.0
  - @btravstack/di@0.30.0

## 0.29.0

### Minor Changes

- 22dc6fc: `orpc()` and the OpenAPI routes report a defect to `Observers` before oRPC answers `500`, as an `orpc` / `defect` operation carrying the cause and the procedure's path. The client still sees only `INTERNAL_SERVER_ERROR`, and an error the contract declares is not reported. Both answerers now read `Observers`, which `httpServer()` already provides, so no root changes.

### Patch Changes

- Updated dependencies [1d2ac78]
- Updated dependencies [5bf7ace]
  - @btravstack/config@0.29.0
  - @btravstack/http-server@0.29.0
  - @btravstack/core@0.29.0
  - @btravstack/htmx-server@0.29.0
  - @btravstack/contract@0.29.0
  - @btravstack/di@0.29.0

## 0.28.0

### Patch Changes

- Updated dependencies [3964fd7]
  - @btravstack/http-server@0.28.0
  - @btravstack/htmx-server@0.28.0
  - @btravstack/config@0.28.0
  - @btravstack/contract@0.28.0
  - @btravstack/core@0.28.0
  - @btravstack/di@0.28.0

## 0.27.0

### Minor Changes

- bd99464: `inject` is optional, absent meaning `{}`, on `OrpcController`, `OrpcRouter`,
  `HtmxGet`, `HtmxPost`, `TemporalWorkflowActivities`, `TemporalActivities`,
  `AmqpHandler` and `AmqpHandlers`. A piece whose every dependency comes off the
  unit declares `unit` alone instead of `inject: {}` beside it.

### Patch Changes

- Updated dependencies [bd99464]
  - @btravstack/htmx-server@0.27.0
  - @btravstack/core@0.27.0
  - @btravstack/http-server@0.27.0
  - @btravstack/config@0.27.0
  - @btravstack/contract@0.27.0
  - @btravstack/di@0.27.0

## 0.26.0

### Minor Changes

- f8c4a76: `HttpModule` takes an `openapi` option — `true`, or `openApiRoutes()`'s options
  — that serves the router as OpenAPI routes beside RPC. The module's `cors` and
  `compression` reach both answerers unless the option's record pins its own, so
  `cors: true` no longer has to be repeated on `openApiRoutes()`. `openapi`
  without a `router` is refused at the call. `openApiRoutes()` stays on the
  `/openapi` subpath for roots built on `http()`.
- 8994a35: `HttpModule` provides the pieces its router and fragments compose. A root that
  keeps its controllers itself lists each once, in `api.OrpcRouter(contract)([…])`,
  instead of again in `provides`; a slice that provides and exports its own piece
  keeps working, since the same provider seen twice is one provider. The composed
  providers carry their pieces on `pieces`, for a root built on `http()`.
- 7c7ce8d: The environment variables a graph reads are in its type. A `Config` field names its variable and whether it must be set; `Config.provider` (and the new `Config.env`) put the names in the provider's needs as `EnvReading<Required, Optional>`; every starter's module type names what it reads. `start`, `runMain` and `@btravstack/testing`'s `boot` type their `env` by it, with the kernel's own variables: a required variable must be present, and a misspelt or unread one is a compile error. `StartEnvironment<typeof Root>` types an environment kept apart from the call. A reader that names nothing — `Env` injected whole, a hand-written `ConfigField<T>` — keeps the environment open, as before. A variable a starter option can pin is optional in the type.

### Patch Changes

- Updated dependencies [8994a35]
- Updated dependencies [0034a32]
- Updated dependencies [7c7ce8d]
  - @btravstack/htmx-server@0.26.0
  - @btravstack/config@0.26.0
  - @btravstack/http-server@0.26.0
  - @btravstack/core@0.26.0
  - @btravstack/contract@0.26.0
  - @btravstack/di@0.26.0

## 0.25.0

### Patch Changes

- Updated dependencies [c8e1023]
  - @btravstack/http-server@0.25.0
  - @btravstack/htmx-server@0.25.0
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
  - @btravstack/htmx-server@0.24.0
  - @btravstack/http-server@0.24.0
  - @btravstack/contract@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [4f6c649]
  - @btravstack/di@0.23.0
  - @btravstack/config@0.23.0
  - @btravstack/core@0.23.0
  - @btravstack/htmx-server@0.23.0
  - @btravstack/http-server@0.23.0
  - @btravstack/contract@0.23.0

## 0.22.0

### Patch Changes

- @btravstack/config@0.22.0
  - @btravstack/contract@0.22.0
  - @btravstack/core@0.22.0
  - @btravstack/di@0.22.0
  - @btravstack/htmx-server@0.22.0
  - @btravstack/http-server@0.22.0

## 0.21.0

### Minor Changes

- 888df26: Split the HTTP runtime from its oRPC, htmx, and GraphQL answerers. Each protocol now has an explicit package and required peers. Add a separate GraphQL gateway that calls the order oRPC API. The GraphQL answerer binds its own typed request units, disables Yoga's wildcard CORS and console logging defaults, and accepts Yoga plugins for schema-specific controls.

### Patch Changes

- Updated dependencies [888df26]
  - @btravstack/http-server@0.21.0
  - @btravstack/htmx-server@0.21.0
  - @btravstack/config@0.21.0
  - @btravstack/contract@0.21.0
  - @btravstack/core@0.21.0
  - @btravstack/di@0.21.0
