# @btravstack/mcp-server

## 0.64.1

### Patch Changes

- @btravstack/contract@0.64.1
  - @btravstack/core@0.64.1
  - @btravstack/di@0.64.1
  - @btravstack/http-server@0.64.1

## 0.64.0

### Patch Changes

- @btravstack/contract@0.64.0
  - @btravstack/core@0.64.0
  - @btravstack/di@0.64.0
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
  - @btravstack/contract@0.63.0
  - @btravstack/core@0.63.0
  - @btravstack/di@0.63.0
  - @btravstack/http-server@0.63.0

## 0.62.1

### Patch Changes

- Updated dependencies [cb68f57]
  - @btravstack/core@0.62.1
  - @btravstack/http-server@0.62.1
  - @btravstack/contract@0.62.1
  - @btravstack/di@0.62.1

## 0.62.0

### Patch Changes

- @btravstack/http-server@0.62.0
  - @btravstack/contract@0.62.0
  - @btravstack/core@0.62.0
  - @btravstack/di@0.62.0

## 0.61.0

### Patch Changes

- @btravstack/http-server@0.61.0
  - @btravstack/contract@0.61.0
  - @btravstack/core@0.61.0
  - @btravstack/di@0.61.0

## 0.60.0

### Patch Changes

- Updated dependencies [f2317a3]
  - @btravstack/http-server@0.60.0
  - @btravstack/contract@0.60.0
  - @btravstack/core@0.60.0
  - @btravstack/di@0.60.0

## 0.59.0

### Patch Changes

- Updated dependencies [e5da1f6]
  - @btravstack/http-server@0.59.0
  - @btravstack/contract@0.59.0
  - @btravstack/core@0.59.0
  - @btravstack/di@0.59.0

## 0.58.0

### Patch Changes

- @btravstack/contract@0.58.0
  - @btravstack/core@0.58.0
  - @btravstack/di@0.58.0
  - @btravstack/http-server@0.58.0

## 0.57.0

### Patch Changes

- @btravstack/contract@0.57.0
  - @btravstack/core@0.57.0
  - @btravstack/di@0.57.0
  - @btravstack/http-server@0.57.0

## 0.56.1

### Patch Changes

- @btravstack/http-server@0.56.1
  - @btravstack/contract@0.56.1
  - @btravstack/core@0.56.1
  - @btravstack/di@0.56.1

## 0.56.0

### Patch Changes

- Updated dependencies [88338ac]
- Updated dependencies [88338ac]
  - @btravstack/http-server@0.56.0
  - @btravstack/core@0.56.0
  - @btravstack/contract@0.56.0
  - @btravstack/di@0.56.0

## 0.55.1

### Patch Changes

- Updated dependencies [152f99d]
  - @btravstack/http-server@0.55.1
  - @btravstack/contract@0.55.1
  - @btravstack/core@0.55.1
  - @btravstack/di@0.55.1

## 0.55.0

### Patch Changes

- Updated dependencies [3acdfa5]
- Updated dependencies [3acdfa5]
  - @btravstack/http-server@0.55.0
  - @btravstack/core@0.55.0
  - @btravstack/contract@0.55.0
  - @btravstack/di@0.55.0

## 0.54.0

### Patch Changes

- Updated dependencies [bd3bbb2]
  - @btravstack/http-server@0.54.0
  - @btravstack/contract@0.54.0
  - @btravstack/core@0.54.0
  - @btravstack/di@0.54.0

## 0.53.0

### Patch Changes

- @btravstack/contract@0.53.0
  - @btravstack/core@0.53.0
  - @btravstack/di@0.53.0
  - @btravstack/http-server@0.53.0

## 0.52.0

### Patch Changes

- @btravstack/contract@0.52.0
  - @btravstack/core@0.52.0
  - @btravstack/di@0.52.0
  - @btravstack/http-server@0.52.0

## 0.51.0

### Patch Changes

- @btravstack/contract@0.51.0
  - @btravstack/core@0.51.0
  - @btravstack/di@0.51.0
  - @btravstack/http-server@0.51.0

## 0.50.0

### Patch Changes

- Updated dependencies [777ca82]
  - @btravstack/contract@0.50.0
  - @btravstack/http-server@0.50.0
  - @btravstack/core@0.50.0
  - @btravstack/di@0.50.0

## 0.49.0

### Patch Changes

- @btravstack/contract@0.49.0
  - @btravstack/core@0.49.0
  - @btravstack/di@0.49.0
  - @btravstack/http-server@0.49.0

## 0.48.1

### Patch Changes

- @btravstack/contract@0.48.1
  - @btravstack/core@0.48.1
  - @btravstack/di@0.48.1
  - @btravstack/http-server@0.48.1

## 0.48.0

### Minor Changes

- d24f983: Expose immutable HTTP request metadata to request-scoped providers and retain the native request, unit host and cancellation signal in typed oRPC controller contexts. Seed the same metadata for RPC, OpenAPI, htmx, GraphQL and MCP request units.

### Patch Changes

- Updated dependencies [d24f983]
  - @btravstack/http-server@0.48.0
  - @btravstack/contract@0.48.0
  - @btravstack/core@0.48.0
  - @btravstack/di@0.48.0

## 0.47.0

### Patch Changes

- @btravstack/contract@0.47.0
  - @btravstack/core@0.47.0
  - @btravstack/di@0.47.0
  - @btravstack/http-server@0.47.0

## 0.46.0

### Patch Changes

- 4d91402: Model authentication dependency outages as AuthenticatorUnavailable and answer 503 across HTTP answerers. Add openApiDocumentRoute to publish a supplied OpenAPI document at an exact public path.
- Updated dependencies [4d91402]
- Updated dependencies [660e817]
  - @btravstack/http-server@0.46.0
  - @btravstack/core@0.46.0
  - @btravstack/contract@0.46.0
  - @btravstack/di@0.46.0

## 0.45.1

### Patch Changes

- @btravstack/contract@0.45.1
  - @btravstack/core@0.45.1
  - @btravstack/di@0.45.1
  - @btravstack/http-server@0.45.1

## 0.45.0

### Patch Changes

- @btravstack/contract@0.45.0
  - @btravstack/core@0.45.0
  - @btravstack/di@0.45.0
  - @btravstack/http-server@0.45.0

## 0.44.1

### Patch Changes

- @btravstack/contract@0.44.1
  - @btravstack/core@0.44.1
  - @btravstack/di@0.44.1
  - @btravstack/http-server@0.44.1

## 0.44.0

### Patch Changes

- Updated dependencies [5dcf450]
- Updated dependencies [0fcf5fa]
  - @btravstack/http-server@0.44.0
  - @btravstack/contract@0.44.0
  - @btravstack/core@0.44.0
  - @btravstack/di@0.44.0

## 0.43.0

### Patch Changes

- Updated dependencies [2e3662b]
  - @btravstack/http-server@0.43.0
  - @btravstack/contract@0.43.0
  - @btravstack/core@0.43.0
  - @btravstack/di@0.43.0

## 0.42.0

### Patch Changes

- Updated dependencies [b1c37f2]
  - @btravstack/http-server@0.42.0
  - @btravstack/contract@0.42.0
  - @btravstack/core@0.42.0
  - @btravstack/di@0.42.0

## 0.41.0

### Patch Changes

- @btravstack/contract@0.41.0
  - @btravstack/core@0.41.0
  - @btravstack/di@0.41.0
  - @btravstack/http-server@0.41.0

## 0.40.0

### Patch Changes

- @btravstack/contract@0.40.0
  - @btravstack/core@0.40.0
  - @btravstack/di@0.40.0
  - @btravstack/http-server@0.40.0

## 0.39.1

### Patch Changes

- Updated dependencies [1c3e10b]
  - @btravstack/core@0.39.1
  - @btravstack/http-server@0.39.1
  - @btravstack/contract@0.39.1
  - @btravstack/di@0.39.1

## 0.39.0

### Patch Changes

- dfe5898: Challenge verified Bearer credentials missing a route scope with `insufficient_scope`, one sufficient scope alternative and matching protected-resource metadata. Preserve application challenges and keep business, cookie and API-key refusals separate. Custom Bearer authenticators opt in with `bearer: true`.
- Updated dependencies [dfe5898]
  - @btravstack/http-server@0.39.0
  - @btravstack/contract@0.39.0
  - @btravstack/core@0.39.0
  - @btravstack/di@0.39.0

## 0.38.0

### Minor Changes

- b2b4d89: New package: `@btravstack/mcp-server`, a Model Context Protocol answerer over the official SDK. `mcp(auth, { server, requires?, units?, unit?, prefix? })` serves the `McpServer` your `server` function builds, per request, over a stateless Streamable HTTP transport answering JSON, under `/mcp` by default. It authenticates through the shared `defineAuth()` schemes (a bare `401` or `403`, so `protectedResource()`'s challenge rides the `401`), forks the request's unit, bounds the body by `HTTP_BODY_LIMIT`, and hands `server` the principal, the unit and `toolResult`, which answers a tool from a `Result`: `Ok` as text or structured content, `Err`, a `ToolRefused`, as a tool error carrying its `text`, a defect as a generic tool error reported to `Observers`. `McpModule` is its deployment root: the module `GraphqlModule` was, moved to `@btravstack/http-server/internal` as `AnswererModule` since nothing in it was GraphQL's, so both names are now that one root.

### Patch Changes

- Updated dependencies [f1eb578]
  - @btravstack/http-server@0.38.0
  - @btravstack/contract@0.38.0
  - @btravstack/core@0.38.0
  - @btravstack/di@0.38.0
