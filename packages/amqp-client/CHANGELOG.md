# @btravstack/amqp-client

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

### Minor Changes

- bad02b1: **Breaking:** `amqpClient(port, contract, options?)` now returns a `Module`
  that peers on `@btravstack/core` and `@btravstack/config`, instead of a bare
  provider over an application settings port. It reads `AMQP_URL` (default
  `amqp://127.0.0.1:5672`) and `AMQP_CONNECT_TIMEOUT_MS` (default `5000`), the
  worker starter's variables, each pinned by the `url` and `connectTimeoutMs`
  options. Its error channel is `ConfigInvalid | ConnectionError`. It contributes
  an `amqp-client:<port id>` health check that fails while the client is not
  connected, and reports the client library's warnings and errors, such as a
  failed connection attempt, to `Observers`.

  Migration: install the two new peers, drop the settings port, and move the
  call from `provides` to `imports`.

  ```ts
  // Before
  Module("Publisher")({
    provides: [amqpClient(OrderClient, orderContract, AmqpConfig), orderPublisher],
  });

  // After
  Module("Publisher")({
    imports: [amqpClient(OrderClient, orderContract)],
    provides: [orderPublisher],
  });
  ```

  A settings port that did not read those variables becomes options:
  `amqpClient(OrderClient, orderContract, { url, connectTimeoutMs })`.

### Patch Changes

- 117b4cd: Bound start-up against a broker that accepts TCP but never answers the AMQP
  handshake. The `@amqp-contract/client` and `@amqp-contract/worker` peers now
  start at `^3.0.1`, the release that fixes it upstream, and their `unthrown`
  peer at `^5.12.2`, the floor that release's dependencies require: start-up fails within
  `connectTimeoutMs` (`AMQP_CONNECT_TIMEOUT_MS`) with a `ConnectionError` that
  reads `connect ETIMEDOUT`, instead of never settling. A caller's own
  `connectionOptions.connectionOptions.timeout` is kept.
- @btravstack/config@0.61.0
  - @btravstack/core@0.61.0
  - @btravstack/di@0.61.0

## 0.60.0

### Patch Changes

- @btravstack/di@0.60.0

## 0.59.0

### Patch Changes

- @btravstack/di@0.59.0

## 0.58.0

### Patch Changes

- @btravstack/di@0.58.0

## 0.57.0

### Patch Changes

- @btravstack/di@0.57.0

## 0.56.1

### Patch Changes

- @btravstack/di@0.56.1

## 0.56.0

### Patch Changes

- @btravstack/di@0.56.0

## 0.55.1

### Patch Changes

- @btravstack/di@0.55.1

## 0.55.0

### Patch Changes

- @btravstack/di@0.55.0

## 0.54.0

### Patch Changes

- @btravstack/di@0.54.0

## 0.53.0

### Patch Changes

- @btravstack/di@0.53.0

## 0.52.0

### Patch Changes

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

### Patch Changes

- @btravstack/di@0.36.0

## 0.35.1

### Patch Changes

- @btravstack/di@0.35.1

## 0.35.0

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
