# @btravstack/temporal-worker

## 0.64.1

### Patch Changes

- @btravstack/config@0.64.1
  - @btravstack/core@0.64.1
  - @btravstack/di@0.64.1

## 0.64.0

### Patch Changes

- @btravstack/config@0.64.0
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
  - @btravstack/core@0.63.0
  - @btravstack/di@0.63.0

## 0.62.1

### Patch Changes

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

### Patch Changes

- @btravstack/config@0.61.0
  - @btravstack/core@0.61.0
  - @btravstack/di@0.61.0

## 0.60.0

### Patch Changes

- @btravstack/config@0.60.0
  - @btravstack/core@0.60.0
  - @btravstack/di@0.60.0

## 0.59.0

### Patch Changes

- @btravstack/config@0.59.0
  - @btravstack/core@0.59.0
  - @btravstack/di@0.59.0

## 0.58.0

### Minor Changes

- 0d92d4a: Add `withTemporalDiagnostics` to scope diagnostic configuration without eagerly
  creating Temporal's native Runtime. Startup refusals and defects before the first
  native connection can exit naturally; configuration is restored on every outcome
  without closing an existing or still-active Runtime. The eager installer remains
  available for applications that explicitly own its lifetime.

### Patch Changes

- 1ad4e2d: Read projected Temporal credential files from a coherent immutable generation.
  Resolve and verify file targets around each batch, retry bounded generation
  changes, and retain all stable validation failures. A Kubernetes Secret swap can
  no longer mix an old certificate with a new private key or turn old-generation
  garbage collection into a false reload refusal.
- @btravstack/config@0.58.0
  - @btravstack/core@0.58.0
  - @btravstack/di@0.58.0

## 0.57.0

### Minor Changes

- dbe4df5: Expose named workflow cache and workflow/activity execution capacity options with matching environment bindings. Preserve SDK defaults when unset and validate fixed-capacity settings before startup.

### Patch Changes

- @btravstack/config@0.57.0
  - @btravstack/core@0.57.0
  - @btravstack/di@0.57.0

## 0.56.1

### Patch Changes

- @btravstack/config@0.56.1
  - @btravstack/core@0.56.1
  - @btravstack/di@0.56.1

## 0.56.0

### Minor Changes

- 88338ac: Add a shared, explicit diagnostic disclosure policy for logs, starter-owned traces and Temporal SDK/runtime logging. Production policies keep static diagnostic identities and allowlisted bounded fields while excluding free-text failures, stacks, nested causes and arbitrary payloads. Add a pre-start Temporal installer that forwards native Core logs through the same boundary, and an explicit sensitive-debug policy without changing Result outcomes or default sink behavior.

### Patch Changes

- Updated dependencies [88338ac]
  - @btravstack/core@0.56.0
  - @btravstack/config@0.56.0
  - @btravstack/di@0.56.0

## 0.55.1

### Patch Changes

- @btravstack/config@0.55.1
  - @btravstack/core@0.55.1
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

- Updated dependencies [3acdfa5]
  - @btravstack/core@0.55.0
  - @btravstack/config@0.55.0
  - @btravstack/di@0.55.0

## 0.54.0

### Patch Changes

- @btravstack/config@0.54.0
  - @btravstack/core@0.54.0
  - @btravstack/di@0.54.0

## 0.53.0

### Patch Changes

- @btravstack/config@0.53.0
  - @btravstack/core@0.53.0
  - @btravstack/di@0.53.0

## 0.52.0

### Minor Changes

- 2c978fd: Secure the Temporal connection with TLS, mTLS or an API key, configured from Temporal's own environment variables (`TEMPORAL_TLS`, `TEMPORAL_TLS_SERVER_CA_CERT_PATH`, `TEMPORAL_TLS_SERVER_NAME`, `TEMPORAL_TLS_CLIENT_CERT_PATH`, `TEMPORAL_TLS_CLIENT_KEY_PATH`, `TEMPORAL_API_KEY`) plus `TEMPORAL_API_KEY_PATH` and `TEMPORAL_CREDENTIALS_RELOAD_MS`. Mounted certificate and key files are read again on that interval: a renewed certificate moves the worker or client to a new connection, a renewed API key is set on the open one, without a restart. A combination it cannot connect with is a `ConfigInvalid` at startup. `@btravstack/temporal-client` now peer-depends on `@btravstack/config` and exports `temporalSecurity`.

### Patch Changes

- @btravstack/config@0.52.0
  - @btravstack/core@0.52.0
  - @btravstack/di@0.52.0

## 0.51.0

### Minor Changes

- dbca88e: New package: `@btravstack/temporal-testing`, the Temporal test server for the specs of `@btravstack/temporal-worker` and `@btravstack/temporal-client` consumers. It peers on `@temporalio/client`, `@temporalio/common`, `testcontainers` and `vitest`, and on no `@btravstack/*` package. `temporalServer` and `temporalEnvironment` keep their shapes, and so does the default export used as a `globalSetup`.

  The server is now the Temporal CLI's development server: one `temporalio/temporal:1.9.1` container running `server start-dev` in memory. It replaces `temporalio/auto-setup` with PostgreSQL on a network of their own. By default it is **reused**: every Vitest run on the Docker host attaches to one server, including concurrent runs in other processes, and the server outlives the run. Each spec file stays isolated by the namespace `temporalEnvironment` registers. `temporalServer({ reuse: false })` owns a server for the run and stops it at the end. `startupTimeoutMs` now defaults to `60_000`, since the server needs no schema step.

  **Breaking:** `@btravstack/temporal-worker` no longer exports `/testing`, and no longer declares `testcontainers` and `vitest` as optional peers. To migrate:

  - add `@btravstack/temporal-testing` as a dev dependency, with `@temporalio/client` and `@temporalio/common` if the workspace does not already have them;
  - replace `"@btravstack/temporal-worker/testing"` with `"@btravstack/temporal-testing"` in `globalSetup` and in imports;
  - pass `reuse: false` to `temporalServer` to keep stopping the server at the end of each run.

  `testcontainers` and `vitest` stay dev dependencies where they already were. `docker rm -f $(docker ps -aq --filter name=btravstack-temporal-)` removes the shared server.

### Patch Changes

- @btravstack/config@0.51.0
  - @btravstack/core@0.51.0
  - @btravstack/di@0.51.0

## 0.50.0

### Patch Changes

- @btravstack/config@0.50.0
  - @btravstack/core@0.50.0
  - @btravstack/di@0.50.0

## 0.49.0

### Minor Changes

- 763a861: Allow a validated runtime task queue through TEMPORAL_TASK_QUEUE or a taskQueue pin without changing logical activity-provider identities.

  Infer AMQP deployment contracts from their supplied topology while retaining schema-checked logical handler providers.

  Require the released AMQP beta.12 and Temporal beta.15 trains and exercise their public runtime binding APIs.

### Patch Changes

- @btravstack/config@0.49.0
  - @btravstack/core@0.49.0
  - @btravstack/di@0.49.0

## 0.48.1

### Patch Changes

- 5949ed4: Scope Temporal activity-piece DI identities by the contract task queue so separate workers can reuse activity keys without collisions. Preserve wire names and uncovered-activity checks.
- @btravstack/config@0.48.1
  - @btravstack/core@0.48.1
  - @btravstack/di@0.48.1

## 0.48.0

### Patch Changes

- @btravstack/config@0.48.0
  - @btravstack/core@0.48.0
  - @btravstack/di@0.48.0

## 0.47.0

### Patch Changes

- @btravstack/config@0.47.0
  - @btravstack/core@0.47.0
  - @btravstack/di@0.47.0

## 0.46.0

### Patch Changes

- Updated dependencies [660e817]
  - @btravstack/core@0.46.0
  - @btravstack/config@0.46.0
  - @btravstack/di@0.46.0

## 0.45.1

### Patch Changes

- @btravstack/config@0.45.1
  - @btravstack/core@0.45.1
  - @btravstack/di@0.45.1

## 0.45.0

### Patch Changes

- @btravstack/config@0.45.0
  - @btravstack/core@0.45.0
  - @btravstack/di@0.45.0

## 0.44.1

### Patch Changes

- @btravstack/config@0.44.1
  - @btravstack/core@0.44.1
  - @btravstack/di@0.44.1

## 0.44.0

### Patch Changes

- @btravstack/config@0.44.0
  - @btravstack/core@0.44.0
  - @btravstack/di@0.44.0

## 0.43.0

### Patch Changes

- @btravstack/config@0.43.0
  - @btravstack/core@0.43.0
  - @btravstack/di@0.43.0

## 0.42.0

### Patch Changes

- @btravstack/config@0.42.0
  - @btravstack/core@0.42.0
  - @btravstack/di@0.42.0

## 0.41.0

### Patch Changes

- @btravstack/config@0.41.0
  - @btravstack/core@0.41.0
  - @btravstack/di@0.41.0

## 0.40.0

### Patch Changes

- @btravstack/config@0.40.0
  - @btravstack/core@0.40.0
  - @btravstack/di@0.40.0

## 0.39.1

### Patch Changes

- Updated dependencies [1c3e10b]
  - @btravstack/core@0.39.1
  - @btravstack/config@0.39.1
  - @btravstack/di@0.39.1

## 0.39.0

### Patch Changes

- @btravstack/config@0.39.0
  - @btravstack/core@0.39.0
  - @btravstack/di@0.39.0

## 0.38.0

### Patch Changes

- @btravstack/config@0.38.0
  - @btravstack/core@0.38.0
  - @btravstack/di@0.38.0

## 0.37.0

### Patch Changes

- @btravstack/config@0.37.0
  - @btravstack/core@0.37.0
  - @btravstack/di@0.37.0

## 0.36.0

### Minor Changes

- 7b844ad: Adopt `@temporal-contract/*` 8.0.0-beta.14: cross-queue `context.executeActivity` from workflows and standalone activities from clients. `TemporalModule`'s `workflows` is optional, so an activity-only contract (a rendering pool's queue) boots a worker with no workflow bundle. `ensureSchedule` no longer answers `WorkflowNotInContractError`, which beta.12 removed: an undeclared name is a defect.

### Patch Changes

- @btravstack/config@0.36.0
  - @btravstack/core@0.36.0
  - @btravstack/di@0.36.0

## 0.35.1

### Patch Changes

- @btravstack/config@0.35.1
  - @btravstack/core@0.35.1
  - @btravstack/di@0.35.1

## 0.35.0

### Minor Changes

- 42fe1f1: Install a Temporal `DataConverter` (payload codecs) on both starters. `TemporalModule` takes `dataConverter`, an application-declared port whose `DataConverter` is handed to `Worker.create`; `temporalClient` takes the same port as an optional fourth argument and hands it to `new Client`. One provider, injected where the codec's key store lives, keeps the worker and its clients on one converter.

### Patch Changes

- @btravstack/config@0.35.0
  - @btravstack/core@0.35.0
  - @btravstack/di@0.35.0

## 0.34.0

### Patch Changes

- @btravstack/config@0.34.0
  - @btravstack/core@0.34.0
  - @btravstack/di@0.34.0

## 0.33.0

### Minor Changes

- f5ae34d: Application infrastructure now reaches request and job units with no forwarding. A module's `needs` list is optional: without it, what a module owes is inferred from its providers' `inject` records and its imports, and a root that leaves a port unsupplied is refused at `start`, naming the port. A `needs` list still states and checks an explicit boundary. A unit module reads whatever the application root provides, so the root no longer exports `Logger`, a database client or a configuration port for a unit's sake.

  Two placement rules are now enforced. A unit module that reads `Env` is refused at `start` (`UNIT READS CONFIGURATION — Env is application-scoped`), so configuration is parsed once, at boot. A unit module that provides a port the application scope already provides is refused (at boot for the modules a runtime lists, at the fork otherwise), since each unit would rebuild it; adding a member to one of the application's set ports stays allowed. The migration guide is the new how-to, _Share application infrastructure with units_.

  The bare starters are no longer public. `http` (`@btravstack/orpc-server`), `httpServer` (`@btravstack/http-server`), `amqp` and `temporal` left the packages' entry points, so a deployment root is always `HttpModule`, `GraphqlModule`, `AmqpModule` or `TemporalModule`. Each of those exports its runtime port for `start` to read, so no application writes that export by hand. A root that imported a bare starter becomes the matching module sugar, with the router, handlers or activities passed as its option.

- f690c1c: A Temporal piece can name its own unit module. `TemporalWorkflowActivities(contract, key)({ unit, fork: TenantUnit, sync })` forks `TenantUnit` for that piece's attempts, seeded with the validated input on `ActivityInput(contract)`, while every other piece keeps the worker-wide `unit.activity`. A worker whose activities differ in scope, such as a listing activity beside a per-tenant fan-out, no longer builds a tenant for the listing attempt. The piece's `unit:` is checked against its own module at the piece's call, the module's unmet needs reach `start`, and specs override inside it by the module's name: `overridden(root, [], { unit: { TenantUnit: [...] } })`. A piece whose `fork` is the module `unit.activity` already binds is refused when the runtime is built, since the fork changes nothing.

  `UnitGate` now checks a union of unit modules module by module, so a `fork` (or a bound `unit.activity` / `unit.message`) typed as one of several modules is accepted only when every one of them exports the declared ports.

- b1100ef: `@btravstack/temporal-worker/testing` runs a consumer's specs against a real Temporal server. `temporalServer` is a Vitest `globalSetup` (also the entry's default export) that starts one PostgreSQL and one `temporalio/auto-setup` container per run through `testcontainers`. Its `startupTimeoutMs` option (default five minutes) covers both the health check and the container wait. `temporalEnvironment(prefix)` is a file-scoped fixture that registers a namespace per spec file and answers `{ TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE }` to spread into `boot`'s `env`. `vitest` and `testcontainers` are optional peers of that subpath. Consumers no longer need to depend on `@temporal-contract/testing` or pin its beta.

### Patch Changes

- Updated dependencies [f5ae34d]
- Updated dependencies [f690c1c]
  - @btravstack/di@0.33.0
  - @btravstack/core@0.33.0
  - @btravstack/config@0.33.0

## 0.32.0

### Minor Changes

- edbd7a3: Share application infrastructure export discovery across HTTP, GraphQL, AMQP, and Temporal roots. Worker modules automatically export visible Logger and HealthChecks ports while keeping business exports explicit and private providers hidden.

### Patch Changes

- Updated dependencies [edbd7a3]
  - @btravstack/core@0.32.0
  - @btravstack/config@0.32.0
  - @btravstack/di@0.32.0

## 0.31.0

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
  - @btravstack/di@0.31.0

## 0.30.1

### Patch Changes

- @btravstack/config@0.30.1
  - @btravstack/core@0.30.1
  - @btravstack/di@0.30.1

## 0.30.0

### Patch Changes

- Updated dependencies [a590301]
  - @btravstack/core@0.30.0
  - @btravstack/config@0.30.0
  - @btravstack/di@0.30.0

## 0.29.0

### Patch Changes

- Updated dependencies [1d2ac78]
- Updated dependencies [5bf7ace]
  - @btravstack/config@0.29.0
  - @btravstack/core@0.29.0
  - @btravstack/di@0.29.0

## 0.28.0

### Patch Changes

- @btravstack/config@0.28.0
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
  - @btravstack/core@0.27.0
  - @btravstack/config@0.27.0
  - @btravstack/di@0.27.0

## 0.26.0

### Minor Changes

- 7c7ce8d: The environment variables a graph reads are in its type. A `Config` field names its variable and whether it must be set; `Config.provider` (and the new `Config.env`) put the names in the provider's needs as `EnvReading<Required, Optional>`; every starter's module type names what it reads. `start`, `runMain` and `@btravstack/testing`'s `boot` type their `env` by it, with the kernel's own variables: a required variable must be present, and a misspelt or unread one is a compile error. `StartEnvironment<typeof Root>` types an environment kept apart from the call. A reader that names nothing — `Env` injected whole, a hand-written `ConfigField<T>` — keeps the environment open, as before. A variable a starter option can pin is optional in the type.

### Patch Changes

- Updated dependencies [0034a32]
- Updated dependencies [7c7ce8d]
  - @btravstack/config@0.26.0
  - @btravstack/core@0.26.0
  - @btravstack/di@0.26.0

## 0.25.0

### Patch Changes

- @btravstack/config@0.25.0
  - @btravstack/core@0.25.0
  - @btravstack/di@0.25.0

## 0.24.0

### Patch Changes

- Updated dependencies [a247848]
  - @btravstack/di@0.24.0
  - @btravstack/config@0.24.0
  - @btravstack/core@0.24.0

## 0.23.0

### Patch Changes

- Updated dependencies [4f6c649]
  - @btravstack/di@0.23.0
  - @btravstack/config@0.23.0
  - @btravstack/core@0.23.0

## 0.22.0

### Patch Changes

- @btravstack/config@0.22.0
  - @btravstack/core@0.22.0
  - @btravstack/di@0.22.0

## 0.21.0

### Patch Changes

- @btravstack/config@0.21.0
  - @btravstack/core@0.21.0
  - @btravstack/di@0.21.0

## 0.20.0

### Patch Changes

- Updated dependencies [94d088d]
  - @btravstack/core@0.20.0
  - @btravstack/config@0.20.0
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

### Patch Changes

- Updated dependencies [8e0461b]
- Updated dependencies [a525ecb]
- Updated dependencies [fb06cd9]
- Updated dependencies [a3ce035]
- Updated dependencies [4244b60]
  - @btravstack/core@0.19.0
  - @btravstack/di@0.19.0
  - @btravstack/config@0.19.0

## 0.18.0

### Patch Changes

- Updated dependencies [afae28b]
- Updated dependencies [7e26f15]
  - @btravstack/core@0.18.0
  - @btravstack/config@0.18.0
  - @btravstack/di@0.18.0

## 0.17.0

### Patch Changes

- f050da2: **New in `@btravstack/core`: `mintPiece`, `composeByPrefix` and the `Refuse` type** — the runtime halves of a worker's piece factory and composing provider, which `AmqpHandler` / `AmqpHandlers` and `TemporalWorkflowActivities` / `TemporalActivities` each carried a copy of. A minted handler or activities piece no longer carries a runtime `unit` property: nothing read it, since the record travels with the piece's own wrapper. The `UNCOVERED …` refusals are unchanged.
- 3538048: **New in `@btravstack/core`: `dispatchUnit`, `withUnitRecord`, and the `AnyUnitModule`, `UnitNeedsOf`, `UnitExportsOf`, `UnitRecordOf` and `UnitGate` types.** The AMQP and Temporal workers each carried the same middleware body and the same `context.unit` wrapper, and every package taking a `unit` option declared `AnyUnitModule` again. They now share one copy. Nothing changes for an application: the workers behave exactly as before, and the gates report the same sentences.
- Updated dependencies [acbb93a]
- Updated dependencies [f050da2]
- Updated dependencies [3538048]
- Updated dependencies [c0b9e08]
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

- Updated dependencies [b468999]
  - @btravstack/di@0.16.0
  - @btravstack/config@0.16.0
  - @btravstack/core@0.16.0

## 0.15.0

### Minor Changes

- 5f5efef: Gave a runtime a way to say it has stopped, routed the AMQP library's own
  diagnostics somewhere, and corrected what the drain's reports mean.

  **`Serving.stopped` is the channel for "nobody asked me to".** Optional, so no
  shipped runtime had to change. A runtime had no way to report that it had given
  up, and the lifecycle only ever moved on a signal or a `stop()` call — so a
  Temporal worker whose `run()` rejected mid-flight left the process alive with
  `/readyz` answering `200`, a pod in a Service's endpoints consuming nothing. The
  kernel races the channel against its own shutdown and reports
  `reason: "runtimeStopped"`. A runtime that implements it must **withdraw** after
  a stop the kernel asked for, or it races every clean shutdown.

  `@btravstack/temporal-worker` wires it. `@btravstack/amqp-worker` does not:
  `@amqp-contract/worker` reports a server-initiated consumer cancel as a log line
  and exposes no signal to race. That is stated as a gap rather than papered over.

  **The AMQP starter passes the library a logger, as `Observers` operations.** It
  was given none, so every diagnostic was discarded — a consumer the server
  cancelled, a poison delivery, a spent retry budget, a failed retry publish, a
  channel error. A poison delivery matters most: the library nacks it before the
  handler middleware runs, so the `delivery` operation and the `outcome` dimension
  never saw one, and a poison stream presented as a perfectly healthy worker
  beside a filling dead-letter queue. `warn` and `error` become
  `component: "amqp"`, `name: "broker"` operations; `debug` and `info` are dropped,
  since an observer writes no line for a successful operation anyway.

  **Four claims that a `RetryableError` leaves the delivery un-acked were wrong.**
  Measured against `@amqp-contract/worker@3.0.0-beta.7`: it **acks** the original
  and republishes a copy carrying `x-retry-count + 1`. Only a quorum queue in
  `immediate-requeue` mode nacks with `requeue: true`. So the recommended
  drain-abort arm spends one retry per in-flight message, and a rollout can
  dead-letter work that nothing was wrong with. `prefetch` unset is `10`, not
  uncapped, which two pages also had wrong.

  **`abandoned` means "no longer awaited", not "did not finish", and the process
  may not end by itself.** The kernel stops waiting and cannot cancel; the
  transport keeps running and usually completes. That same transport holds the
  event loop open, and `runMain` never calls `process.exit()`, so an abandoned
  drain ends at Kubernetes' `terminationGracePeriodSeconds` with SIGKILL — exit `2`
  is what the report says rather than what the orchestrator observes. Four pages
  claimed a self-exit. Forcing the transport shut was declined: destroying an AMQP
  connection under an ack in flight loses that ack.

### Patch Changes

- Updated dependencies [5accb9b]
- Updated dependencies [5f5efef]
- Updated dependencies [f0686e1]
- Updated dependencies [e747896]
- Updated dependencies [01318f8]
  - @btravstack/di@0.15.0
  - @btravstack/core@0.15.0
  - @btravstack/config@0.15.0

## 0.14.0

### Patch Changes

- Updated dependencies [dfad5c9]
  - @btravstack/config@0.14.0
  - @btravstack/core@0.14.0
  - @btravstack/di@0.14.0

## 0.13.0

### Minor Changes

- 472e412: The three `@temporal-contract/*` peer floors move to `^8.0.0-beta.9`.

  That release renames two things outright, with no alias:
  `propagateActivityFailure` → `propagateFailure`, and a workflow's
  `idempotency` → `startPolicy`. This package's own surface is untouched — it
  re-exports neither — but its README's composition sample declares a workflow,
  so on beta.7 or beta.8 that sample no longer compiles. A floor that admits a
  version the documentation contradicts is the drift this repo gates everything
  else against, so it moves with the sample.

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

- Updated dependencies [8afca14]
- Updated dependencies [4808582]
  - @btravstack/config@0.13.0
  - @btravstack/core@0.13.0
  - @btravstack/di@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [97314ca]
  - @btravstack/core@0.12.0
  - @btravstack/config@0.12.0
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
  - @btravstack/di@0.11.0

## 0.10.0

### Minor Changes

- 7f23a39: `@btravstack/temporal-worker/schedule` ships `ensureSchedule` — the typed
  schedule client's `create`, made idempotent. A deploy runs again on every
  release, and `create` answers `ScheduleAlreadyExistsError`; this recovers that
  one error into an `update` and leaves every other on the channel, still typed.
  It writes the spec and not the state, so a schedule an operator paused stays
  paused. `@temporal-contract/client` is an optional peer, reached only through
  the subpath.
- 20b1cd3: The handler and activity leaves take **one record** — everything the invocation
  carries, the input included — matching oRPC, which is what an HTTP controller
  here has always taken. Moving a use case between the three transports no longer
  means relearning the function you type.

  ```ts
  place:   ({ errors, context, input })      => …   // HTTP, unchanged
  place:   ({ errors, context, input })      => …   // Temporal
  process: ({ errors, context, raw, input }) => …   // AMQP
  ```

  The convergence happened upstream — btravstack/temporal-contract#415 and
  btravstack/amqp-contract#671 — so this bumps both peers to their new betas
  (`@temporal-contract/*@8.0.0-beta.7`, `@amqp-contract/*@3.0.0-beta.7`) and moves
  the examples and documentation with them. `input` is the field name on all
  three; a local synonym per transport would put the relearning back on the one
  field every leaf touches. The positional second parameter survives, because
  oRPC has it too: `({ errors }, input)` is the same call.

  Two behaviour changes ride along, both from the AMQP library:

  - **An unreachable broker is a modeled `ConnectionError`** (amqp-contract#645),
    so `@btravstack/amqp-worker` NAMES it and maps it to `RuntimeStartFailed` —
    `runMain` exit `1`. The blanket `.recoverDefect(...)` that used to stand there
    is gone, and with it the behaviour that reported a genuine startup bug as the
    same modeled error. A bug now stays a defect and exits `70`.
  - **A topology the broker refuses fails `create()`** (amqp-contract#675) instead
    of handing back a worker whose queues do not exist. It arrives as a defect,
    which is exit `70`: a queue declaration the broker rejects is a broken
    contract, not an operator's business.

  Closes #207.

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
  - @btravstack/core@0.6.0
  - @btravstack/di@0.6.0

## 0.5.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [b921945]
- Updated dependencies [c118a74]
  - @btravstack/di@0.5.0
  - @btravstack/config@0.5.0
  - @btravstack/core@0.5.0

## 0.4.0

### Patch Changes

- @btravstack/config@0.4.0
  - @btravstack/core@0.4.0
  - @btravstack/di@0.4.0

## 0.3.0

### Minor Changes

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

- e2afba6: Compose a worker's handlers and activities from one provider per contract key.

  `AmqpHandler(contract, key)` and `TemporalWorkflowActivities(contract, key)` each
  mint a port from the contract key and return di's own `Provider(port)`, so a slice
  owns its piece and declares only the services that piece calls.
  `AmqpHandlers(contract)([…])` and `TemporalActivities(contract)([…])` compose them:
  every declared key must be covered, and two slices claiming one key are di's
  duplicate-provider defect at build. Both starters' existing call forms are unchanged.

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
- ccdcc32: `releasedBy` is runtime-author toolkit now, exported from `@btravstack/core`.

  It was duplicated verbatim in `@btravstack/temporal-worker` and
  `@btravstack/amqp-worker` — identical bodies, divergent TSDoc — and any runtime
  whose `Serving.drain` awaits work settling on somebody else's clock needs it.
  Two copies was the last cheap moment to hoist.

  ```ts
  drain: (signal) => releasedBy(signal, running);
  ```

  `running`, but no later than the kernel's drain deadline. Without it,
  `Serving.stop` can outlive `drainTimeoutMs` by however long that other clock
  takes — Temporal's `shutdownForceTime`, a broker library's `close()`. The
  losing branch's `Result` is **dropped**, which is the point: once the deadline
  wins the kernel has moved on and nothing consumes the outcome. What that costs
  is the runtime's own business — an un-acked AMQP delivery is redelivered, so
  abandoning one repeats work rather than losing it, while a Temporal activity is
  retried on another worker.

  `whenAborted` stays private to `@btravstack/core`. `releasedBy` is the whole
  use case, and an unqualified "wait for this signal" invites the confusion
  below. Its already-aborted arm is load-bearing: `addEventListener` on an
  aborted signal never fires, so without it the race would hang.

  **`releasedBy` and `Clock.sleep` are not one primitive**, which the issue left
  open. `releasedBy` races work against a **signal** — no duration in it at all,
  so it is `Clock`-agnostic and behaves identically under
  `@btravstack/testing`'s fake clock. The kernel's own drain races work against
  `clock.sleep`, a **duration** on an injected clock the harness controls. They
  look alike; folding them together would drag a clock into a place that has no
  time in it.

- 758c539: Each runtime README carries an `## Options` index: one line per option —
  `connectionOptions`, `defaultConsumerOptions` and `connectTimeoutMs` were
  documented nowhere an npm consumer could see — with the reference page as
  the one detailed home for defaults and reasoning.
- 31f70f7: The repository is `btravstack/btravstack`, so every package's `homepage`,
  `bugs.url` and `repository.url` points there. GitHub redirects the old slug, so
  nothing was broken — but published metadata that names a repository should name
  the one it lives in.
- 5cfc023: The two suites that needed a server now share one with the rest of the
  repository instead of starting their own.

  `@btravstack/amqp-worker` boots against **one RabbitMQ container for the whole gate**
  rather than one per vitest run, and `@btravstack/temporal-worker` against **one
  Temporal server** with a namespace per spec file, in place of a time-skipping
  test server started per vitest worker. Neither suite ever advanced a clock, so
  the skippable clock bought nothing a private namespace does not — and
  `@btravstack/temporal-worker` no longer downloads a 64 MB binary on a cold cache.

  No public surface changes. This is what closed `pnpm test` being
  intermittently red at turbo's default concurrency, where five servers for six
  workspaces made the 60s testcontainers startup wait the first thing to give
  out.

- Updated dependencies [4499df1]
- Updated dependencies [6f964fa]
- Updated dependencies [76f58c4]
- Updated dependencies [41aa1fb]
- Updated dependencies [fc38b9a]
- Updated dependencies [9af980d]
- Updated dependencies [ccdcc32]
- Updated dependencies [82579e8]
- Updated dependencies [f615282]
- Updated dependencies [b8fdee9]
- Updated dependencies [31f70f7]
- Updated dependencies [d5be140]
- Updated dependencies [3bf4036]
- Updated dependencies [74621a1]
  - @btravstack/di@0.3.0
  - @btravstack/config@0.3.0
  - @btravstack/core@0.3.0

## 0.2.0

### Minor Changes

- f9d48ec: **`@btravstack/temporal-worker` becomes a starter, and everything is a provider.**
  `temporal({ contract, workflows, address?, namespace?, gracePeriod?,
  forceAfter? })` is a module providing `TemporalRuntime` (a `Runtime<never,
  TemporalInfo>` on the package's own port over `RuntimePort`), `TemporalConfig`
  (`{ address, namespace }`, bound from `TEMPORAL_ADDRESS` / `TEMPORAL_NAMESPACE`
  unless pinned — explicit beats environment beats default, per field, through
  `Config.pinned`; a pinned field reads nothing from the environment, and the
  declared `Env` need and `ConfigInvalid` stay whatever is pinned) and
  `TemporalConnection` (the `NativeConnection`
  as a resource of the graph, opened with the scope and closed on every exit
  path; a service that will not answer is the modeled `TemporalUnreachable`).
  Import it next to the application, export `TemporalRuntime`, and provide the
  activities on the starter's own activities port.

  **Breaking.** `temporalRuntime`, `activityUnits`, `ActivityMiddleware`,
  `ActivityUnitContext` and `TemporalOptions.needs` / `connection` / `taskQueue`
  / `activities(host)` are gone. The activities are now provided on the
  **starter's own port** — one id, `Port("TemporalActivities")`, framework-owned
  like `TemporalConfig`, since a worker serves one activities record as it
  polls one task queue; typed per contract at the type level, so a provider
  built for one contract cannot be handed to a module declaring another — its
  service the implementations record `declareActivitiesHandler` takes for
  `contract`, with no injected context, built by a provider closing over the
  application's own services. That port is a need of the starter's module: the
  runtime resolves nothing from a `ctx`, `needs` is `never`, and a composition
  root that provides no activities is rejected by `start` for still owing the
  port. The starter calls `declareActivitiesHandler` itself, inside its error
  qualifier, with its unit middleware in place; the middleware injects nothing.
  `@temporal-contract/worker`, `@temporal-contract/contract` and
  `@btravstack/config` join the peer dependencies.

  **`TemporalModule(name)({...})` is the way an application writes its worker
  root.** `TemporalModule(name)({ contract, activities, workflows, address?,
  namespace?, gracePeriod?, forceAfter?, imports?, provides?, exports? })` is
  `Module(name)({...})` for a Temporal worker: `activities` is the **provider**
  on the starter's activities port for `contract` (what `TemporalActivities`
  returns; one built for another contract is refused), and the sugar imports the starter,
  provides the activities and exports `TemporalRuntime` — handing the augmented
  lists to di's own `Module(name)({...})`, whose return type is the sugar's, so
  `start`'s gate and di's see nothing new. `temporal()` stays exported as the primitive
  it delegates to. `TemporalModuleOptions` is exported for the type.

  **`TemporalActivities(contract)` is the activities provider builder.** The
  one call fixes the contract and hands back di's own `Provider(port)` on the
  starter's activities port typed for it — `(deps, arm)` with the usual typing,
  returning a provider that carries the port typed as `provider.port` (di's
  `PortClassOf<"TemporalActivities", ActivitiesOf<C>>`). There is no name to
  give and no hand-declared `class extends Port(name)<…>` line. A hand-written
  `Provider(port)` over the same port still works.

- 2f1974e: The Temporal worker runtime for `@btravstack/core`.

  `temporalRuntime({ connection, taskQueue, workflows, activities, needs })` runs a
  Temporal worker under the kernel's lifecycle: one unit per activity attempt, and
  a drain that releases the kernel at its **own** deadline rather than Temporal's
  `shutdownForceTime` — `@temporalio/worker` exposes no public forced shutdown, so
  stopping the wait is the only escalation available, and the worker keeps winding
  down underneath until the process exits.

  It integrates through `temporal-contract`: add `activityUnits(host)` to
  `declareActivitiesHandler`'s middleware and every activity attempt becomes a
  kernel unit with the application context injected. `temporal-contract` is not a
  peer dependency — the middleware type is structural — and `Result` → activity
  failure is deliberately not mapped here, because `declareActivitiesHandler`
  already does it.

### Patch Changes

- 068399d: **`UnitRecord` gains `signal: AbortSignal`** — the ambient record is five
  fields now, not four. It is the **very** controller the unit's work callback is
  handed, not a copy: one abort, two ways to reach it, fired at the drain
  deadline or at once on a path that skips the drain.

  The gap it closes: a middleware-shaped runtime opens its unit around a call it
  does not own the arguments of. `@btravstack/temporal-worker`'s `activityUnits` and
  `@btravstack/amqp-worker`'s `messageUnits` both hand the kernel a work callback that
  _is_ the library's `next()`, so an activity or a handler had no parameter to
  receive the signal through and the kernel's `drainTimeoutMs` was unobservable
  from inside the work. Injecting a context the transport's contract does not
  type was the alternative, and it is exactly the hidden-dependency shape `di`
  exists to prevent, so the signal travels on the record instead — data about
  this unit, like `deadline`, with nothing to substitute in a test.
  `@btravstack/http-server` is unchanged: it still passes the same signal as its
  handler's third parameter.

  What each transport does with it is the transport's own business, and both
  examples are worked:

  - **`examples/order-amqp-worker`** answers a `RetryableError` when
    `currentUnit()?.signal.aborted`, leaving the delivery un-acked so the broker
    hands it to the next worker. This transport has no cancellation of its own —
    a redelivery is recovery, not cancellation.
  - **`examples/order-temporal-worker`**'s `ShippingService.arrange` fails as a
    **defect**, which the platform retries on another worker. The contract's
    `ShippingUnavailable` is a permanent no and would be the wrong error for "we
    ran out of time". Temporal's `Context.current().cancellationSignal` is a
    different clock — workflow-side cancellation, and worker shutdown after
    `shutdownGraceTime` — so the two are honoured together rather than one
    standing in for the other.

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
