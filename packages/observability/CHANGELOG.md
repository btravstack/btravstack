# @btravstack/observability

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

### Minor Changes

- dba8f09: `diagnosticPolicy` accepts a `"uuid"` field rule beside finite vocabularies and
  numeric bounds. A field declared `"uuid"` keeps a string in the canonical UUID
  form and drops any other value, on log attributes and `cause` attributes alike,
  so a production line can name the entity it is about by an opaque identifier:

  ```ts
  diagnosticPolicy({ fields: { accountId: "uuid" } });
  ```

  Undeclared fields and the existing rules behave as before.

### Patch Changes

- @btravstack/config@0.62.0
  - @btravstack/core@0.62.0
  - @btravstack/di@0.62.0

## 0.61.0

### Patch Changes

- d535f0a: Accept `@opentelemetry/sdk-node` 0.301 beside 0.222. The 0.301 line takes
  metric readers only as `metricReaders`, a list; `otel()` passes SDK options
  through unchanged.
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

### Patch Changes

- @btravstack/config@0.58.0
  - @btravstack/core@0.58.0
  - @btravstack/di@0.58.0

## 0.57.0

### Patch Changes

- @btravstack/config@0.57.0
  - @btravstack/core@0.57.0
  - @btravstack/di@0.57.0

## 0.56.1

### Patch Changes

- 91a69c4: Apply the configured diagnostic policy to ambient unit, trace and tenant correlation before custom sinks, JSON/Pino output and starter-owned spans receive it. The production policy retains opaque UUIDs and nonzero W3C trace IDs, replaces unapproved required identifiers with a static marker and omits an unapproved optional tenant ID. Caller-supplied free text such as an HTTP request ID no longer bypasses the disclosure boundary; unconfigured and explicitly sensitive rendering retain their existing behavior.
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

### Patch Changes

- @btravstack/config@0.52.0
  - @btravstack/core@0.52.0
  - @btravstack/di@0.52.0

## 0.51.0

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

### Patch Changes

- @btravstack/config@0.49.0
  - @btravstack/core@0.49.0
  - @btravstack/di@0.49.0

## 0.48.1

### Patch Changes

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

### Patch Changes

- Updated dependencies [f5ae34d]
- Updated dependencies [f690c1c]
  - @btravstack/di@0.33.0
  - @btravstack/core@0.33.0
  - @btravstack/config@0.33.0

## 0.32.0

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

- a590301: Keep bounded aggregate error constituents and tagged identities in JSON diagnostics, without copying arbitrary secret-bearing payload fields. Redact nested non-error objects, functions and BigInt reasons, and omit malformed or accessor-valued aggregate member lists without losing the diagnostic. Read indexed members through own data descriptors so an accessor cannot drop valid siblings.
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

### Minor Changes

- 23b1781: **Breaking for dashboards: `btravstack.<component>.duration` is now recorded in seconds**, with unit `s` and the OpenTelemetry semantic conventions' bucket boundaries (`0.005` … `10`), instead of milliseconds on the SDK's default buckets. The metric names are unchanged.

  Migration: divide any threshold or panel reading these histograms by 1000 (`> 250` ms becomes `> 0.25`). A Prometheus exporter now suffixes the series `_seconds` where it used to suffix `_milliseconds`, so queries naming the old series need renaming. The other deviations from semconv — span names, no `SpanKind`, the starters' own attribute names — are now stated on the observability reference page.

### Patch Changes

- 5dc6f22: `jsonSink`'s fallback for a line `JSON.stringify` refuses now keeps every field that renders — the unit's `unitId`, `traceId` and `tenantId` included — and names the ones it dropped in `unserialisable` (`["total"]` for a `BigInt` attribute), instead of writing only the time, level and message beside `cause: "[unserialisable]"` whatever the culprit was. The reference page now documents the line's field names.
- 416570e: An operation observed inside a unit — a cache read, a stored object, a sent mail, a query — now opens its span as the CHILD of the unit's `UnitSpanModule` span, and stamps `btravstack.unit_id`, `btravstack.trace_id` and `btravstack.tenant_id` from the ambient record. They used to be root spans with no correlation, so nothing joined them to the unit or to its log lines.
- 7e26f15: **New in `@btravstack/core`: `unitOutcome()` and the `UnitOutcome` type** — how the current unit's work settled (`"ok"`, or `"error"` for an `Err`, a `Defect` or a throw), readable from the unit's own teardown, which is handed only its service. `UnitRecord` is unchanged.

  `@btravstack/observability`'s `UnitSpanModule` uses it: a unit the kernel aborted now ends its span with an error status and the message `aborted`, and a unit whose work failed ends it with an error status. Both used to end unmarked.

- Updated dependencies [afae28b]
- Updated dependencies [7e26f15]
  - @btravstack/core@0.18.0
  - @btravstack/config@0.18.0
  - @btravstack/di@0.18.0

## 0.17.0

### Minor Changes

- c0b9e08: **Removed: `LoggerService.log(level, …)` and `runHealthChecks`' second argument.** Neither had a caller.

  - `LoggerService` keeps one method per level (`logger.fatal("…")` where `logger.log("fatal", "…")` was written), and `createLogger` no longer returns `log`.
  - `runHealthChecks(checks)` takes no options. Each check is held to its own `timeoutMs`, or to `DEFAULT_HEALTH_TIMEOUT_MS` (`800`) when it declares none. That is what `/healthz` already did, since the kernel never passed the option.

### Patch Changes

- Updated dependencies [acbb93a]
- Updated dependencies [f050da2]
- Updated dependencies [3538048]
- Updated dependencies [c0b9e08]
  - @btravstack/core@0.17.0
  - @btravstack/config@0.17.0
  - @btravstack/di@0.17.0

## 0.16.0

### Patch Changes

- afc6801: Moved the persistence starter to **Prisma 8**, which is a different package
  family rather than a version bump: `@prisma/orm-postgres` is the one peer, and
  `@prisma/client`, `@prisma/adapter-pg` and `@prisma/instrumentation` have no
  successor. `@unthrown/prisma` peers on `@prisma/client@^7`, so it goes with
  them. Consumers on Prisma 7 stay on `@btravstack/prisma@0.14`.

  **`client` now receives a binding rather than a driver adapter.**
  `prismaDatabase(name)({ client: ({ url, middleware }) => postgres({
  contractJson, url, middleware }) })`. The middleware in that binding is the
  starter's own observability hook — spread it in, or the queries go unobserved.
  `PrismaLike` requires `raw` and `runtime` to exist and describes neither, which
  is measured rather than lazy: a parameter is contravariant, and the real
  signatures name contract types no package that cannot see a contract could
  spell.

  **Row-level security is DECLARED.** `@@rls` on the model plus a
  `policy_<operation>` block in the contract, planned and applied as ordinary
  migration operations. The whole of `tenantScoped` is gone — the client
  extension, the `$allOperations` hook, the pre-extension-client recursion guard,
  the `this`-polymorphic `$transaction` override, the `$transaction([...])`
  refusal and the hand-copied `ITXClientDenyList`. What replaces it is
  `tenantPinned(db, tenant, work)`, which opens the transaction the
  `set_config(…, true)` is local to.

  **That it opens a transaction is the design, not an implementation detail.** A
  session-scoped pin followed by a separate query was measured to work — and only
  because the pool happened to hand back the same connection. It is the shape a
  `beforeQuery` middleware would have taken, and it fails silently under
  concurrency, which is why there is no middleware.

  **New: `@btravstack/prisma/result`.** Prisma 8 throws a structured error
  carrying PostgreSQL's own SQLSTATE, so `tryQuery(() => query)` answers a
  `Result` with three modeled arms — `UniqueConstraintViolation` (`23505`, with
  the `constraint` the database named, which `P2002` could not say),
  `ForeignKeyViolation` (`23503`) and `NotAuthorized` (`42501`, a write the
  policy's `WITH CHECK` refused). Anything else is a defect. It takes a **thunk**,
  because an `AsyncResult` is eager. The module imports `unthrown` and nothing
  else, so it can move to that repository whole once Prisma 8 is stable.

  **Engine tracing is gone with the engine.** Prisma 8 is a TypeScript runtime
  and ships no telemetry package, so `instrument.ts` and `tracing.ts` collapse
  into one middleware feeding `Observers` — which sees the ORM lane, the SQL
  builder and the raw lane alike, where the v7 `$allModels` wrapper saw only the
  first. It opens the operation in `beforeQuery` and settles it in `afterQuery`,
  paired by `ctx.planExecutionId`, because `Observers` is called at the START and
  answers a finisher precisely so a span can be opened around the work; it
  implements `beforeExecute`/`afterExecute` too, since a SQL-builder statement
  with no `RETURNING` never touches the query hooks and would otherwise go
  unobserved. `Instrumentations` leaves the module's exports and `Logger` leaves
  its needs, since the one `debug` line it existed for has nothing left to report.

  **The example declares a namespace of its own rather than using `public`**, and
  the reference page states the reason carefully because the usual one is
  obsolete: "never use `public`" describes PostgreSQL 14, and 15 revoked
  `CREATE` from `PUBLIC` — measured on this repo's own 18.1 container, an
  ordinary application role already cannot create there. What survives is cost
  asymmetry: a shared database is the ordinary end state and moving a live table
  between schemas later is a downtime-risk migration, where declaring one in the
  first migration costs a block. Grants scope to the schema as a consequence.
  Queries read `db.orm.orders.Order`; Prisma 8 addresses by namespace coordinate
  either way, so this makes the coordinate meaningful rather than removing it.

  **Two gaps are Prisma 8's and are documented rather than worked around.** It
  emits `ENABLE ROW LEVEL SECURITY` with no way to express `FORCE`, so the
  table's owner — the role that ran the migrations — bypasses every policy, and a
  deployment must connect as a non-owner; and it authors no `GRANT`s. Both fail
  quietly, which is why `examples/order-infrastructure` carries "is neither a
  superuser nor exempt from row security" as a standing test.

  `@btravstack/observability`'s `@opentelemetry/sdk-node` peer moves to
  `^0.222.0`, matching the version the catalog has installed since the last bump.
  `^0.221.0` excluded it, which a frozen lockfile was hiding.

- Updated dependencies [b468999]
  - @btravstack/di@0.16.0
  - @btravstack/config@0.16.0
  - @btravstack/core@0.16.0

## 0.15.0

### Patch Changes

- f0686e1: Bound the two lifecycle phases that had no deadline, so a shutdown always
  produces its exit report.

  `stopTimeoutMs` / `STOP_TIMEOUT_MS` (default `5_000`) bounds `stopping` —
  `Serving.stop` **and** the application scope's finalisers — and a crash or a
  second signal before the runtime serves abandons the build. Either reports
  `ExitReport.abandonedAt` (`"stop" | "build"`), emits a new `stoppedWaiting`
  kernel event, and exits `2` under `runMain`. Previously a `release` that never
  settled left the process in `stopping` with no event, no exit code and no
  report, and an uncaught exception mid-build was absorbed entirely.

  It stops waiting rather than cancelling: a wedged finaliser can still hold the
  event loop until SIGKILL, but the report now exists and names the phase. The
  three shutdown timings sum to the Kubernetes grace-period default of 30 s.

  `@btravstack/observability`'s `kernelEvents` logs the new event at `warn` with
  `phase` and `afterMs` as fields; `@btravstack/testing`'s `bootFixture` puts the
  new deadline out of reach so a spec advancing a fake clock through a drain is
  unaffected.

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

- Updated dependencies [f3cc6d5]
- Updated dependencies [f3cc6d5]
- Updated dependencies [51e67bd]
  - @btravstack/config@0.11.0
  - @btravstack/core@0.11.0
  - @btravstack/di@0.11.0

## 0.10.0

### Minor Changes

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

- 1427b48: Internal spelling only, no behaviour change: `Ok(v).toAsync()` and
  `Err(e).toAsync()` are now the pre-lifted `OkAsync(v)` / `ErrAsync(e)` the
  repository's own convention asks for, and a nullable lookup is `fromNullable`
  rather than a hand-written ternary.
- 6e99949: `logLevel`'s parse validates with `ensure` and a type guard rather than a
  `flatMap` returning the value it was handed. The narrowing is now proved by the
  predicate instead of asserted twice with `as Level`.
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

- 82579e8: **Breaking.** `Logger`, `Tracer` and `Meter` — and `LoggerService`, `Level`,
  `LEVELS` and `Attributes` with them — are now declared by `@btravstack/core`
  and imported from there. `@btravstack/observability` keeps every
  implementation (`createLogger`, `jsonSink`, `pinoSink`, `observability()`,
  `otel()`, `UnitSpanModule`) and no longer exports the ports; there is no
  re-export, so one contract has exactly one import path.

  A contract that other framework packages depend on has to be reachable
  without installing an implementation, and the kernel is the package all of
  them already peer on. The tracing pair is also declared **without naming
  OpenTelemetry** now — each is a narrowing that a real OTel `Span`, `Tracer`
  and `Meter` satisfies structurally, so the vendor's types stop at the
  `@btravstack/observability/otel` subpath and a port no longer points at an
  implementation.

  To migrate: change the import, not the code.

  ```diff
  -import { Logger } from "@btravstack/observability";
  -import { Meter, Tracer } from "@btravstack/observability/otel";
  +import { Logger, Meter, Tracer } from "@btravstack/core";
   import { observability } from "@btravstack/observability";
   import { otel } from "@btravstack/observability/otel";
  ```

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
- 31f70f7: The repository is `btravstack/btravstack`, so every package's `homepage`,
  `bugs.url` and `repository.url` points there. GitHub redirects the old slug, so
  nothing was broken — but published metadata that names a repository should name
  the one it lives in.
- 74621a1: Say what the runtime bound. The `serving` event now carries `info` and
  `probePort`.

  The kernel knew every bound port and never said one out loud. `probePort()` and
  `runtimeInfo()` resolved them, both were tested, and neither had a single
  production consumer — an application booted, said `serving`, and did not say
  what it was serving on. So `PORT=0` and `PROBE_PORT=0` were supported and
  unusable: the ephemeral bind is deliberate, but a human running the process had
  no way to learn which port they got, and the feature was reachable only from a
  test holding the `RunningApp`.

  ```ts
  | { readonly type: "serving"
      readonly runtime: string
      readonly info: unknown
      readonly probePort: number | undefined }
  ```

  Additive, so an exhaustive `EventSink` keeps compiling. `info` is `unknown`
  because the kernel does not know a runtime's `Info` at the event union —
  `RuntimeInfoOf<X>` is read off the module at `start`'s call site — and a sink
  is serialising it anyway; a generic `KernelEvent<Info>` would infect
  `EventSink`, `stderrSink` and every adapter for one field none of them reads
  structurally. `probePort` is its own field rather than part of `info`, because
  the probe server is the **kernel's** listener and publishing it as something
  the runtime said would be a small lie.

  `@btravstack/observability`'s `kernelEvents` spreads `info` into the line's
  attributes when it is a plain record, so the three runtimes get `port`,
  `taskQueue` + `namespace` and `queues` on their `serving` line with no
  per-runtime logging code — the point of putting it on the event. The record
  guard is also what keeps a hand-rolled runtime publishing a string from
  costing the line.

  `examples/` drops its hardcoded dev ports for `0`. Pinning `3000` and
  `9000`/`9001`/`9002` was the workaround for this gap, and it broke on parallel
  worktrees — two checkouts running `pnpm dev` collided on all four ports.

  Not included, and declined for the record: auto-increment on a busy port. The
  probe port is a contract with the kubelet, so quietly binding `9001` when
  `9000` is taken means the probe hits nothing and the pod flaps. An occupied
  `PROBE_PORT` is a real misconfiguration and `RuntimeStartFailed` naming
  `"probes"` stays the right answer.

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

- 18e8943: **`@btravstack/observability`** — observability for the kernel, starting with
  logging.

  `Logger` is a di port over a deliberately strict interface, and every
  difference from NestJS's logger is a defect it does not have: a port rather
  than a class you `new` (no static instance, no `useLogger` reaching past DI),
  `with(attributes)` returning a new logger rather than `setContext` mutating the
  one every caller shares, a flat record of scalars rather than `any` varargs, a
  dedicated `cause` channel (an `Error`'s `message` and `stack` are
  non-enumerable, so `JSON.stringify` alone drops exactly the part worth
  keeping), six fixed levels, and a guarantee that a log call cannot throw — a
  broken sink is swallowed rather than becoming an outage.

  - **Correlation is not the caller's job.** `createLogger` reads
    `currentUnit()` **per call**, so every line written inside a unit carries its
    `traceId`, `unitId` and `tenantId` — one application-scope logger, correct
    for every request, with nothing threaded through the call stack.
  - **`observability({ sink?, level? })`** provides `Logger` and `LoggerConfig`,
    bound from `LOG_LEVEL` (default `info`) and validated once: a level outside
    the six is a `ConfigInvalid` naming the variable, exit `78` under `runMain`,
    rather than a silent fallback.
  - **`jsonSink`** is the default — one JSON object per line on stdout, no
    runtime dependency — with the unit's ids as top-level fields a log backend
    indexes. **`pinoSink`** lives behind the `@btravstack/observability/pino`
    subpath, with `pino` as an optional peer; the level filter stays this
    package's, so there is one filter in the process.
  - **`kernelEvents(logger)`** turns the kernel's nine lifecycle events into log
    lines in that same stream, keeping each event's fields as attributes — pass
    it as `StartOptions.onEvent`.

  Traces and metrics are not here yet; the package is named for the whole because
  logs, traces and metrics share a correlation id, a resource, a config slice and
  a flush-on-shutdown lifecycle.

### Patch Changes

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
