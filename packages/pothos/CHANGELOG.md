# @btravstack/pothos

## 0.64.1

### Patch Changes

- @btravstack/contract@0.64.1

## 0.64.0

### Patch Changes

- @btravstack/contract@0.64.0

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

## 0.62.1

### Patch Changes

- Updated dependencies [cb68f57]
  - @btravstack/contract@0.62.1

## 0.62.0

### Patch Changes

- @btravstack/contract@0.62.0

## 0.61.0

### Patch Changes

- @btravstack/contract@0.61.0

## 0.60.0

### Patch Changes

- @btravstack/contract@0.60.0

## 0.59.0

### Patch Changes

- @btravstack/contract@0.59.0

## 0.58.0

### Patch Changes

- @btravstack/contract@0.58.0

## 0.57.0

### Patch Changes

- @btravstack/contract@0.57.0

## 0.56.1

### Patch Changes

- @btravstack/contract@0.56.1

## 0.56.0

### Patch Changes

- @btravstack/contract@0.56.0

## 0.55.1

### Patch Changes

- @btravstack/contract@0.55.1

## 0.55.0

### Patch Changes

- @btravstack/contract@0.55.0

## 0.54.0

### Patch Changes

- @btravstack/contract@0.54.0

## 0.53.0

### Patch Changes

- @btravstack/contract@0.53.0

## 0.52.0

### Patch Changes

- @btravstack/contract@0.52.0

## 0.51.0

### Patch Changes

- @btravstack/contract@0.51.0

## 0.50.0

### Minor Changes

- 777ca82: Add `contractInputSchema` and `contractOutputSchema` under
  `@btravstack/contract/orpc`. They preserve the original Zod schema and its
  client/server codec types, and reject missing, non-Zod or chained schemas at
  composition. The optional entry requires Zod and oRPC contract peers.

  Pothos reuses the input accessor through its existing `contractInput` export;
  install its new `@btravstack/contract` peer alongside the plugin.

### Patch Changes

- Updated dependencies [777ca82]
  - @btravstack/contract@0.50.0

## 0.49.0

No changes in this release.

## 0.48.1

No changes in this release.

## 0.48.0

No changes in this release.

## 0.47.0

No changes in this release.

## 0.46.0

No changes in this release.

## 0.45.1

No changes in this release.

## 0.45.0

No changes in this release.

## 0.44.1

No changes in this release.

## 0.44.0

No changes in this release.

## 0.43.0

No changes in this release.

## 0.42.0

No changes in this release.

## 0.41.0

No changes in this release.

## 0.40.0

No changes in this release.

## 0.39.1

No changes in this release.

## 0.39.0

No changes in this release.

## 0.38.0

No changes in this release.

## 0.37.0

No changes in this release.

## 0.36.0

No changes in this release.

## 0.35.1

No changes in this release.

## 0.35.0

No changes in this release.

## 0.34.0

No changes in this release.

## 0.33.0

### Minor Changes

- e74f94e: Allow `procedureField` and `procedureConnection` to declare field-local refusal maps, merged over shared builder defaults. Local entries take precedence, while compile-time coverage still follows each call's actual failures and input validation.

## 0.32.0

No changes in this release.

## 0.31.0

No changes in this release.

## 0.30.1

### Patch Changes

- 5fcbe04: Preserve sanitized UNAUTHORIZED and FORBIDDEN operation errors with @unthrown/pothos defect masking, including procedure connections and DataLoader keys. Genuine GraphQLError defects remain masked.

## 0.30.0

No changes in this release.

## 0.29.0

No changes in this release.

## 0.28.0

### Minor Changes

- 1fe915f: New package: Pothos fields that call oRPC procedures. `t.procedureField` and
  `t.procedureConnection` validate a field's input through the procedure's own
  contract, decode its answer, and answer each error it declares as the GraphQL
  error class the builder's `orpc: { refusals }` registers for its code — a
  registry missing a code `call` can fail with does not compile. `UNAUTHORIZED` and
  `FORBIDDEN` are answered as GraphQL's own error with `extensions.code`.
  `loadProcedure` and `procedureErrors` give the same answer through a
  DataLoader.
