---
"@btravstack/amqp-client": minor
"@btravstack/amqp-worker": minor
"@btravstack/cache": minor
"@btravstack/config": minor
"@btravstack/contract": minor
"@btravstack/core": minor
"@btravstack/di": minor
"@btravstack/entity": minor
"@btravstack/graphql-server": minor
"@btravstack/htmx-server": minor
"@btravstack/http-client": minor
"@btravstack/http-server": minor
"@btravstack/keys": minor
"@btravstack/mailer": minor
"@btravstack/mcp-server": minor
"@btravstack/oauth-client": minor
"@btravstack/observability": minor
"@btravstack/orpc-server": minor
"@btravstack/outbox": minor
"@btravstack/pothos": minor
"@btravstack/prisma": minor
"@btravstack/storage": minor
"@btravstack/temporal-client": minor
"@btravstack/temporal-testing": minor
"@btravstack/temporal-worker": minor
"@btravstack/testing": minor
---

Time is the native `Temporal` API, and the clock and the id generator are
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
