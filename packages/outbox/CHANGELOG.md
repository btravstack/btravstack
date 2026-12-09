# @btravstack/outbox

## 0.64.1

### Patch Changes

- @btravstack/config@0.64.1
  - @btravstack/core@0.64.1
  - @btravstack/di@0.64.1

## 0.64.0

### Minor Changes

- f7e6ece: **Breaking:** the relay's tenants are a port, `OutboxTenants`, rather than
  the `tenants` option of `outbox()` and `outboxRuntime()`. A root that provides
  none does not compile. The relay asks the port when it starts and again every
  `OUTBOX_TENANTS_REFRESH_MS` (default `10000`, at least `1000`; pinned by
  `tenantsRefreshMs`), so a tenant created while the process runs is served
  without a rollout.

  - `configuredOutboxTenants({ tenants? })` is the list as before:
    `OUTBOX_TENANTS`, or the list pinned at the call.
  - `prismaOutboxTenants(db, list)` on `@btravstack/outbox/prisma` reads every
    page of a `@btravstack/prisma/rls` `tenantListing`. The relay's role needs
    `EXECUTE` on the listing's function, which its migration grants, and nothing
    else.
  - A tenant the source no longer lists is served until a sweep finds nothing
    pending for it, so a fact committed with its removal still goes out and a
    refused one stays on the lag check. Its published rows are no longer pruned
    afterwards.
  - A source that answers `Err` or defects stops nothing: the known tenants keep
    being served, the failure is an `outbox` / `tenants` error on `Observers`,
    and the `outbox` health check reports `the tenant source did not answer`
    until the next answer.

  **Breaking for dashboards:** `btravstack.tenant_id` is no longer an attribute
  of `btravstack.outbox.operations`. The tenant count is now the data's, so the
  id is a detail, on the publish span and the error lines only.

  Migration: move the list from the module to a provider beside the store and
  the publisher. `OUTBOX_TENANTS` is read as before.

  ```ts
  // Before
  Module("Relay")({
    imports: [outbox({ tenants: ["acme"] })],
    provides: [store, publisher],
  });

  // After
  Module("Relay")({
    imports: [outbox()],
    provides: [store, publisher, configuredOutboxTenants({ tenants: ["acme"] })],
  });
  ```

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

- @btravstack/config@0.56.1
  - @btravstack/core@0.56.1
  - @btravstack/di@0.56.1

## 0.56.0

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

### Minor Changes

- 5587177: Use `Temporal.Instant` for outbox occurrence timestamps, pending reads and
  publisher envelopes, preserving PostgreSQL microseconds. The memory store
  accepts an optional precise occurrence time and health checks retain
  submillisecond lag.

  Install the new `temporal-polyfill` peer. Outbox now requires Node 22.12 or
  newer so its CommonJS entry can load the ESM polyfill. Replace timestamp
  `toISOString()` calls with `toString()` and `getTime()` with
  `epochMilliseconds` only at integrations that require millisecond precision.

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

### Minor Changes

- 9366004: Add `outboxRuntime()` and `OutboxRuntime` for standalone relay processes using `runMain`, kernel probes, deadline-aware drain and scope teardown. Keep `outbox()` for embedded relays.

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

### Minor Changes

- b29b9df: `outbox()` takes `concurrency`, which pins `OUTBOX_CONCURRENCY` (default `4`): at most that many tenants hold a claim or a prune — each a pooled connection, a claim inside a transaction across its batch's publishes — at once, and the rest wait their turn in order. Previously every configured tenant could claim at the same moment, so as many busy tenants as the pool has connections (10, `pg`'s default) starved a publisher sharing that pool. A stop answers a tenant still waiting for a slot at once; release waits only for the batches in flight.
- e3d9625: The relay prunes published rows: with `retainMs` (`OUTBOX_RETAIN_MS`) set, each
  tenant's rows published longer ago are deleted after a sweep that did not come
  back full, a thousand at a time — once a minute, and a second apart while
  batches come back full — pinned to the tenant and holding its lock as a claim
  does. Unset, rows are kept as before. `OutboxStore` gains `prune(tenantId,
  olderThanMs, limit)`, measured on the store's own clock, which
  `prismaOutboxStore` and `memoryOutboxStore` implement.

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

- dafe570: `prismaOutboxStore` pins each tenant before it reads or marks, transaction-
  locally, so the outbox table may carry `@@rls` like any tenant-owned table and
  the relay may connect as a non-owner, `NOBYPASSRLS` role. The setting defaults
  to `app.tenant_id` (`tenantSetting`), and on a table without row security the
  pin changes nothing. The health check's `oldestPending` now reads each tenant
  pinned, on one connection. `columns` names the physical columns of a model
  mapped with `@map`.

### Patch Changes

- Updated dependencies [bd99464]
  - @btravstack/core@0.27.0
  - @btravstack/config@0.27.0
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

- a59b346: Run each configured tenant's relay loop independently so a pending claim or publish for one tenant does not block another tenant's due messages. Keep publication serial within each tenant and wait for in-flight work on stop.
- Updated dependencies [94d088d]
  - @btravstack/core@0.20.0
  - @btravstack/config@0.20.0
  - @btravstack/di@0.20.0

## 0.19.0

### Minor Changes

- cc21398: **New package: `@btravstack/outbox`, the transactional outbox relay.** `outbox()` claims each tenant's oldest pending messages, hands them to the application's `OutboxPublisher` in outbox order, marks published what was published, and backs off on a refusal — at-least-once, with a per-tenant claim so N replicas take turns on a tenant while each claiming session lives (subscribers deduplicate on the outbox id) and each tenant's committed facts go out in outbox order; one tenant's back-off slows no other. It contributes an `outbox` health check reporting, in one round trip, a tenant whose oldest pending message is older than `OUTBOX_MAX_LAG_MS`, reports every claim and publish to `Observers`, and sleeps on the kernel's `Clock` so a test can drive it. `@btravstack/outbox/prisma`'s `prismaOutboxStore` is the Prisma 8 store, claiming under a transaction-scoped advisory lock; `memoryOutboxStore` is the in-process one. The transaction that writes a business row and its outbox row stays the application's.

### Patch Changes

- Updated dependencies [8e0461b]
- Updated dependencies [a525ecb]
- Updated dependencies [fb06cd9]
- Updated dependencies [a3ce035]
- Updated dependencies [4244b60]
  - @btravstack/core@0.19.0
  - @btravstack/di@0.19.0
  - @btravstack/config@0.19.0
