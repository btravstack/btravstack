# @btravstack/temporal-testing

## 0.64.1

No changes in this release.

## 0.64.0

No changes in this release.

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

## 0.62.1

No changes in this release.

## 0.62.0

No changes in this release.

## 0.61.0

No changes in this release.

## 0.60.0

No changes in this release.

## 0.59.0

No changes in this release.

## 0.58.0

No changes in this release.

## 0.57.0

No changes in this release.

## 0.56.1

No changes in this release.

## 0.56.0

No changes in this release.

## 0.55.1

No changes in this release.

## 0.55.0

No changes in this release.

## 0.54.0

No changes in this release.

## 0.53.0

### Minor Changes

- 627d880: Export `temporalNamespace(address, prefix = "spec")`, the namespace registration `temporalEnvironment` uses, with no test context. It registers `<prefix>-<uuid>`, waits until every Temporal service can use it, and resolves to its name, so a Vitest `globalSetup` that starts workers shared across spec files can register one namespace for the run instead of polling `default` on the shared server. A namespace still unusable after a minute, or a server that stops answering its reads, now rejects with an error naming it, the server's last answer as its `cause`; this applies to `temporalEnvironment` too.

### Patch Changes

- 0b0ff5f: `temporalServer` now waits for a concurrent run's container for up to `startupTimeoutMs`, with a backoff from 100 ms to 1 s, instead of ten attempts 100 ms apart. On a loaded Docker host, such as a CI Docker-in-Docker that has just pulled the image, Docker can list the winner's container more than a second after it reserves the name, and the refused run failed its global setup with Docker's `409`.

## 0.52.0

No changes in this release.

## 0.51.0

### Minor Changes

- dbca88e: New package: `@btravstack/temporal-testing`, the Temporal test server for the specs of `@btravstack/temporal-worker` and `@btravstack/temporal-client` consumers. It peers on `@temporalio/client`, `@temporalio/common`, `testcontainers` and `vitest`, and on no `@btravstack/*` package. `temporalServer` and `temporalEnvironment` keep their shapes, and so does the default export used as a `globalSetup`.

  The server is now the Temporal CLI's development server: one `temporalio/temporal:1.9.1` container running `server start-dev` in memory. It replaces `temporalio/auto-setup` with PostgreSQL on a network of their own. By default it is **reused**: every Vitest run on the Docker host attaches to one server, including concurrent runs in other processes, and the server outlives the run. Each spec file stays isolated by the namespace `temporalEnvironment` registers. `temporalServer({ reuse: false })` owns a server for the run and stops it at the end. `startupTimeoutMs` now defaults to `60_000`, since the server needs no schema step.

  **Breaking:** `@btravstack/temporal-worker` no longer exports `/testing`, and no longer declares `testcontainers` and `vitest` as optional peers. To migrate:

  - add `@btravstack/temporal-testing` as a dev dependency, with `@temporalio/client` and `@temporalio/common` if the workspace does not already have them;
  - replace `"@btravstack/temporal-worker/testing"` with `"@btravstack/temporal-testing"` in `globalSetup` and in imports;
  - pass `reuse: false` to `temporalServer` to keep stopping the server at the end of each run.

  `testcontainers` and `vitest` stay dev dependencies where they already were. `docker rm -f $(docker ps -aq --filter name=btravstack-temporal-)` removes the shared server.
