# @btravstack/temporal-client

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
  - @btravstack/config@0.62.1
  - @btravstack/di@0.62.1

## 0.62.0

### Patch Changes

- @btravstack/config@0.62.0
  - @btravstack/core@0.62.0
  - @btravstack/di@0.62.0

## 0.61.0

### Minor Changes

- 9c2cca3: **Breaking:** `temporalConnection(connectionPort, settingsPort, { apiKey? })`
  and `temporalClient(clientPort, connectionPort, settingsPort, dataConverter?)`
  are replaced by one call, `temporalClient(clientPort, options?)`, which returns
  a `Module` that peers on `@btravstack/core`. The connection is now the
  module's own; the settings port, `TemporalClientSettings`, `temporalSecurity`
  and `TemporalConnectionSecurity` are gone from the surface. The module reads
  `TEMPORAL_ADDRESS` (default `127.0.0.1:7233`), `TEMPORAL_NAMESPACE` (default
  `default`) and the connection-security variables, the worker starter's,
  pinning the first two by the `address` and `namespace` options. Its error
  channel is `ConfigInvalid | TemporalClientUnreachable`, with
  `TemporalApiKeyUnavailable` when `apiKey` is given. It contributes a
  `temporal-client:<port id>` health check that asks the service's gRPC health
  endpoint, and reports a credential file it cannot re-read to `Observers`.

  Migration: install `@btravstack/core`, drop the connection and settings ports,
  and move the call from `provides` to `imports`; the converter and the API key
  source become options.

  ```ts
  // Before
  Module("Scheduling")({
    provides: [
      temporalSettings,
      temporalConnection(OrdersConnection, TemporalSettings, { apiKey: OrdersApiKey }),
      temporalClient(OrdersClient, OrdersConnection, TemporalSettings, OrdersConverter),
    ],
  });

  // After
  Module("Scheduling")({
    imports: [temporalClient(OrdersClient, { apiKey: OrdersApiKey, dataConverter: OrdersConverter })],
  });
  ```

  A settings port that did not read those variables becomes options:
  `temporalClient(OrdersClient, { address, namespace })`. Code that needed the
  raw connection reads `client.raw.connection`.

### Patch Changes

- @btravstack/config@0.61.0
  - @btravstack/core@0.61.0
  - @btravstack/di@0.61.0

## 0.60.0

### Patch Changes

- @btravstack/config@0.60.0
  - @btravstack/di@0.60.0

## 0.59.0

### Patch Changes

- @btravstack/config@0.59.0
  - @btravstack/di@0.59.0

## 0.58.0

### Patch Changes

- 1ad4e2d: Read projected Temporal credential files from a coherent immutable generation.
  Resolve and verify file targets around each batch, retry bounded generation
  changes, and retain all stable validation failures. A Kubernetes Secret swap can
  no longer mix an old certificate with a new private key or turn old-generation
  garbage collection into a false reload refusal.
- @btravstack/config@0.58.0
  - @btravstack/di@0.58.0

## 0.57.0

### Patch Changes

- @btravstack/config@0.57.0
  - @btravstack/di@0.57.0

## 0.56.1

### Patch Changes

- @btravstack/config@0.56.1
  - @btravstack/di@0.56.1

## 0.56.0

### Patch Changes

- @btravstack/config@0.56.0
  - @btravstack/di@0.56.0

## 0.55.1

### Patch Changes

- @btravstack/config@0.55.1
  - @btravstack/di@0.55.1

## 0.55.0

### Minor Changes

- 3acdfa5: Allow applications to compose a renewable Temporal bearer credential source
  through an `apiKey` port. The source owns acquisition and expiry; the starters
  require TLS, refresh through `setApiKey`, and fail closed when the source becomes
  unavailable. Clients close and recover on a fresh reading; workers withdraw
  readiness and stop so the orchestrator can restart them.

  Correct `runMain` to return a failure code when a runtime stops before any
  shutdown request. `ExitReport.unexpectedRuntimeStop` distinguishes that path
  from an explicit stop, preserving normal caller and signal shutdown behavior.

  Close allocated Temporal client connections when initialization or reconnection
  fails; retain initialization and cleanup failures when cleanup defects.

### Patch Changes

- @btravstack/config@0.55.0
  - @btravstack/di@0.55.0

## 0.54.0

### Patch Changes

- @btravstack/config@0.54.0
  - @btravstack/di@0.54.0

## 0.53.0

### Patch Changes

- @btravstack/config@0.53.0
  - @btravstack/di@0.53.0

## 0.52.0

### Minor Changes

- 2c978fd: Secure the Temporal connection with TLS, mTLS or an API key, configured from Temporal's own environment variables (`TEMPORAL_TLS`, `TEMPORAL_TLS_SERVER_CA_CERT_PATH`, `TEMPORAL_TLS_SERVER_NAME`, `TEMPORAL_TLS_CLIENT_CERT_PATH`, `TEMPORAL_TLS_CLIENT_KEY_PATH`, `TEMPORAL_API_KEY`) plus `TEMPORAL_API_KEY_PATH` and `TEMPORAL_CREDENTIALS_RELOAD_MS`. Mounted certificate and key files are read again on that interval: a renewed certificate moves the worker or client to a new connection, a renewed API key is set on the open one, without a restart. A combination it cannot connect with is a `ConfigInvalid` at startup. `@btravstack/temporal-client` now peer-depends on `@btravstack/config` and exports `temporalSecurity`.

### Patch Changes

- @btravstack/config@0.52.0
  - @btravstack/di@0.52.0

## 0.51.0

### Patch Changes

- @btravstack/di@0.51.0

## 0.50.0

### Patch Changes

- @btravstack/di@0.50.0

## 0.49.0

### Patch Changes

- 763a861: Allow a validated runtime task queue through TEMPORAL_TASK_QUEUE or a taskQueue pin without changing logical activity-provider identities.

  Infer AMQP deployment contracts from their supplied topology while retaining schema-checked logical handler providers.

  Require the released AMQP beta.12 and Temporal beta.15 trains and exercise their public runtime binding APIs.

- @btravstack/di@0.49.0

## 0.48.1

### Patch Changes

- @btravstack/di@0.48.1

## 0.48.0

### Patch Changes

- @btravstack/di@0.48.0

## 0.47.0

### Patch Changes

- @btravstack/di@0.47.0

## 0.46.0

### Patch Changes

- @btravstack/di@0.46.0

## 0.45.1

### Patch Changes

- @btravstack/di@0.45.1

## 0.45.0

### Patch Changes

- @btravstack/di@0.45.0

## 0.44.1

### Patch Changes

- @btravstack/di@0.44.1

## 0.44.0

### Patch Changes

- @btravstack/di@0.44.0

## 0.43.0

### Patch Changes

- @btravstack/di@0.43.0

## 0.42.0

### Patch Changes

- @btravstack/di@0.42.0

## 0.41.0

### Patch Changes

- @btravstack/di@0.41.0

## 0.40.0

### Patch Changes

- @btravstack/di@0.40.0

## 0.39.1

### Patch Changes

- @btravstack/di@0.39.1

## 0.39.0

### Patch Changes

- @btravstack/di@0.39.0

## 0.38.0

### Patch Changes

- @btravstack/di@0.38.0

## 0.37.0

### Patch Changes

- @btravstack/di@0.37.0

## 0.36.0

### Minor Changes

- 7b844ad: Adopt `@temporal-contract/*` 8.0.0-beta.14: cross-queue `context.executeActivity` from workflows and standalone activities from clients. `TemporalModule`'s `workflows` is optional, so an activity-only contract (a rendering pool's queue) boots a worker with no workflow bundle. `ensureSchedule` no longer answers `WorkflowNotInContractError`, which beta.12 removed: an undeclared name is a defect.

### Patch Changes

- @btravstack/di@0.36.0

## 0.35.1

### Patch Changes

- @btravstack/di@0.35.1

## 0.35.0

### Minor Changes

- 42fe1f1: Install a Temporal `DataConverter` (payload codecs) on both starters. `TemporalModule` takes `dataConverter`, an application-declared port whose `DataConverter` is handed to `Worker.create`; `temporalClient` takes the same port as an optional fourth argument and hands it to `new Client`. One provider, injected where the codec's key store lives, keeps the worker and its clients on one converter.

### Patch Changes

- @btravstack/di@0.35.0

## 0.34.0

### Patch Changes

- @btravstack/di@0.34.0

## 0.33.0

### Patch Changes

- Updated dependencies [f5ae34d]
  - @btravstack/di@0.33.0

## 0.32.0

### Patch Changes

- @btravstack/di@0.32.0

## 0.31.0

### Patch Changes

- @btravstack/di@0.31.0

## 0.30.1

### Patch Changes

- @btravstack/di@0.30.1

## 0.30.0

### Patch Changes

- @btravstack/di@0.30.0

## 0.29.0

### Patch Changes

- @btravstack/di@0.29.0

## 0.28.0

### Patch Changes

- @btravstack/di@0.28.0

## 0.27.0

### Patch Changes

- @btravstack/di@0.27.0

## 0.26.0

### Patch Changes

- @btravstack/di@0.26.0

## 0.25.0

### Patch Changes

- @btravstack/di@0.25.0

## 0.24.0

### Patch Changes

- Updated dependencies [a247848]
  - @btravstack/di@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [4f6c649]
  - @btravstack/di@0.23.0

## 0.22.0

### Minor Changes

- 03913e6: Add standalone scoped DI providers for typed AMQP and Temporal clients. The
  calling packages depend on the upstream client libraries, without worker
  dependencies.

### Patch Changes

- @btravstack/di@0.22.0
