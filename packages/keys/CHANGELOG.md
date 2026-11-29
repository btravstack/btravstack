# @btravstack/keys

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
