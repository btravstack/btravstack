# @btravstack/keys

## 0.64.1

### Patch Changes

- @btravstack/config@0.64.1
  - @btravstack/core@0.64.1
  - @btravstack/di@0.64.1

## 0.64.0

### Minor Changes

- 6537c81: `EnvelopeKeys` has a second adapter, and the port no longer speaks one
  vendor's vocabulary.

  **Added: `@btravstack/keys/transit`.** `transitKeys()` provides `EnvelopeKeys`
  over the Transit secrets engine of OpenBao or HashiCorp Vault, through the
  platform's `fetch`, with no new dependency. Each owner has a Transit key named
  `<KEYS_TRANSIT_KEY_PREFIX><owner>`, created with `derived=true`: the
  derivation context binds every wrapped generation to its owner and key id, so
  a blob handed in for another is refused, never unwrapped, and `provision`
  refuses a key that is not derived. `erase` deletes the owner's key at once.
  The cache, the single flight per generation, the observation and the zeroing
  are the KMS adapter's, shared.

  The token is a declared dependency: `transitKeys()` needs the `TransitToken`
  port, asked before every request with the owner the request is about.
  `transitTokenFile()` reads a token an agent or a projected volume keeps fresh;
  `transitJwtLogin()` logs in through the Kubernetes or the JWT auth method with
  the pod's service-account token, and renews before the lease ends. A provider
  of the application's own can answer a token per owner. A token that cannot be
  obtained, and a permission the server refuses, are `KeysUnavailable`, never an
  erasure.

  **Changed, not breaking for a caller that matches on the tag:**
  `KeyErased.reason` keeps its four values, now defined by what an operator can
  still do rather than by a KMS exception: `disabled` (switched off, can be
  switched back on), `pending_deletion` (deleted, still restorable),
  `not_found` (gone, or never made), `refused` (the blob is not this owner's or
  key id's). `kmsKeys()` answers exactly what it answered before.

  **Breaking, for a caller that reads it:** a `ConfigInvalid` from `kmsKeys()`
  names its port `KmsKeysConfig`, where it said `KeysConfig`.

  Both adapters run one shared contract spec against their real service: KMS on
  LocalStack, Transit on an OpenBao container.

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

- 4d91402: Use Node WebCrypto key types so Node consumers can derive and encrypt without the DOM library or casts.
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

### Minor Changes

- 8efc5f6: New package: `@btravstack/keys`, envelope keys for a multi-tenant service. The `EnvelopeKeys` port holds one root key per owner, in generations named by a key id: `provision(owner, keyId)` makes a generation under the owner's AWS KMS key and answers its wrapped blob to keep, `rootKey(generation)` unwraps it in memory into a non-extractable HKDF key, cached for a TTL with one request shared by concurrent callers, and `erase(owner)` schedules the deletion of the owner's KMS key, after which every generation answers `KeyErased`. A disabled, deleted, missing or refusing key is `KeyErased` (`owner`, `keyId`, `reason`); anything else is `KeysUnavailable`, never cached. The encryption context binds `{ owner, keyId }`, so a blob presented for another owner or key id is refused rather than unwrapped. `deriveKey(root, { namespace, purpose, version }, { algorithm, usages })` derives a key per purpose with HKDF-SHA-256.

  `kmsKeys()` from `@btravstack/keys/kms` is the adapter, with `@aws-sdk/client-kms` an optional peer. It reads `KEYS_KMS_REGION` and `KEYS_KMS_ALIAS_PREFIX` (an owner's key is the alias `<prefix><owner>`), and `KEYS_KMS_ENDPOINT` (default AWS's own), `KEYS_CACHE_TTL_MS` (default 300000) and `KEYS_KMS_PENDING_WINDOW_DAYS` (default 30), pinned by `endpoint`, `cacheTtlMs` and `pendingWindowDays`. Every KMS request is reported to `Observers`.

### Patch Changes

- @btravstack/config@0.45.0
  - @btravstack/core@0.45.0
  - @btravstack/di@0.45.0
