---
title: "@btravstack/keys"
description: The complete surface of @btravstack/keys — the EnvelopeKeys port, KeyGeneration, KeyErased and KeysUnavailable, deriveKey and KeyPurpose, kmsKeys() over AWS KMS and transitKeys() over OpenBao or Vault Transit with its TransitToken providers, the cache, erasure and Observers seam, and the KEYS_* variables.
---

<!-- doctest: prelude
import { Module, Port, Provider } from "@btravstack/di";
import { Err, Ok, P, type AsyncResult } from "unthrown";
-->

# @btravstack/keys

> **Reference.** A complete, structured description of `@btravstack/keys`:
> the `EnvelopeKeys` port a multi-tenant service depends on for one root key
> per owner, its two modeled errors, `deriveKey` for a key per purpose, and
> its two adapters: `kmsKeys()` over AWS KMS and `transitKeys()` over the
> Transit engine of OpenBao or HashiCorp Vault.

An **owner** is whoever a key belongs to, a tenant usually. Each owner has a
key of its own in the key-management service, and any number of
**generations**, each a root key wrapped by that key and named by a **key
id**. Erasing the owner is deleting its key: every generation becomes
unreadable at once, and with it whatever was encrypted under a key derived
from one. The recipe is
[Keep envelope keys per owner](/how-to/keep-envelope-keys-per-owner).

```sh
pnpm add @btravstack/keys @btravstack/core @btravstack/config @btravstack/di unthrown
pnpm add @aws-sdk/client-kms # for @btravstack/keys/kms
```

Every dependency is a peer. `@aws-sdk/client-kms` is optional: only
`@btravstack/keys/kms` imports it, so a package that only derives keys,
depends on the port, or composes `@btravstack/keys/transit`, never installs
it. Node `>=26.1`.

An application depends on the port and names no service; the root that
composes it imports one adapter. Both answer the same errors for the same
situations, which one shared spec proves against each real service.

## The port

<!-- doctest: signature=@btravstack/keys -->

```ts
type KeyGeneration = {
  readonly owner: string;
  readonly keyId: string;
  readonly wrapped: Uint8Array;
};
```

`EnvelopeKeys`'s service has three methods.

| Method                    | Answers                                                          |
| ------------------------- | ---------------------------------------------------------------- |
| `rootKey(generation)`     | `AsyncResult<webcrypto.CryptoKey, KeyErased \| KeysUnavailable>` |
| `provision(owner, keyId)` | `AsyncResult<KeyGeneration, KeyErased \| KeysUnavailable>`       |
| `erase(owner)`            | `AsyncResult<void, KeysUnavailable>`                             |

- **`rootKey`** unwraps a generation in memory and answers a non-extractable
  HKDF `webcrypto.CryptoKey` (usages `deriveKey`, `deriveBits`): a root to derive from,
  never one to encrypt with. It is kept for the cache's TTL, and callers asking
  for one generation while it is being unwrapped share one request.
- **`provision`** makes a new generation under the owner's key and answers
  it. `wrapped` is not secret, so the application keeps it wherever it keeps
  configuration: a mounted Secret, a file, an object store, a row. Rotating is
  provisioning another key id; the earlier generations stay readable.
- **`erase`** erases every generation of the owner at once. Erasing an owner
  already erased, or one that never had a key, answers `Ok`.

The key id is the application's: it records which generation encrypted what,
beside the ciphertext, and chooses which one encrypts next.

## The errors

| Error             | Fields                        | Means                                                                                        |
| ----------------- | ----------------------------- | -------------------------------------------------------------------------------------------- |
| `KeyErased`       | `owner`, `keyId`, `reason`    | the generation will never be unwrapped again: an answer, not an outage                       |
| `KeysUnavailable` | `operation`, `owner`, `cause` | the service could not be asked: throttling, the network, a permission; asked again next call |

`reason` says why a generation is erased, by what an operator can still do
about it:

| `reason`           | The owner's key is                                  | `kmsKeys()` reads it from                               | `transitKeys()` reads it from                      |
| ------------------ | --------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------- |
| `disabled`         | switched off, and can be switched back on           | `DisabledException`                                     | a key version older than `min_decryption_version`  |
| `pending_deletion` | deleted, while an operator can still restore it     | `KMSInvalidStateException`: a scheduled deletion        | a soft-deleted key (OpenBao)                       |
| `not_found`        | gone, or was never made                             | `NotFoundException`: no key under the alias             | `encryption key not found`                         |
| `refused`          | there, and does not accept the blob for this key id | `InvalidCiphertextException` or `IncorrectKeyException` | a failed authentication, or a blob that is not one |

A blob presented for another key id, or another owner, is `refused` rather than
unwrapped: the service binds both to the blob, so it can never answer someone
else's key. A permission the service refuses is `KeysUnavailable`, never an
erasure. A caller says "erased" for all four the same way:

```ts
import { EnvelopeKeys, type KeyGeneration, type KeysUnavailable } from "@btravstack/keys";

class Readable extends Port("ReferenceReadable")<{
  readonly check: (generation: KeyGeneration) => AsyncResult<"readable" | "erased", KeysUnavailable>;
}> {}

export const readable = Provider(Readable)({
  inject: { keys: EnvelopeKeys },
  sync: ({ keys }) => ({
    check: (generation) =>
      keys
        .rootKey(generation)
        .map((): "readable" | "erased" => "readable")
        .flatMapErrCases((matcher) =>
          matcher
            .with(P.tag("KeyErased"), () => Ok("erased" as const))
            .with(P.tag("KeysUnavailable"), (unavailable) => Err(unavailable)),
        ),
  }),
});
```

## deriveKey

```ts
import type { webcrypto } from "node:crypto";

import { deriveKey } from "@btravstack/keys";

declare const root: webcrypto.CryptoKey;

const sealing = deriveKey(root, { namespace: "payloads", purpose: "seal", version: 1 }, {
  algorithm: { name: "AES-GCM", length: 256 },
  usages: ["encrypt", "decrypt"],
});
```

`deriveKey(root, purpose, derived)` answers
`AsyncResult<webcrypto.CryptoKey, InvalidKeyPurpose>`: HKDF-SHA-256 over the root, an
empty salt (the root is uniformly random already) and
`info = <namespace>/<purpose>/v<version>`. The key is never extractable.

<!-- doctest: signature=@btravstack/keys -->

```ts
type KeyPurpose = {
  readonly namespace: string;
  readonly purpose: string;
  readonly version: number;
};
```

- **One key per purpose, so one nonce budget per purpose.** Two uses never
  draw random AES-GCM nonces from one key.
- **`namespace` and `purpose`** are ASCII letters, digits, `.`, `_` and `-`,
  so no two purposes spell the same `info`. A `/`, an empty segment or a
  `version` that is not a positive integer is `InvalidKeyPurpose`.
- **`version`** retires a derived key without a new root: raise it, and
  derive the old one for what it already protects.
- **`derived`** is WebCrypto's: `algorithm` an AES or HMAC key type, `usages`
  what the key may do.

## kmsKeys()

```ts
import { kmsKeys } from "@btravstack/keys/kms";

export const Keys = Module("ReferenceKeys")({
  imports: [kmsKeys()],
  exports: [EnvelopeKeys],
});
```

`kmsKeys(options?)` from `@btravstack/keys/kms` answers a `Module` providing
`EnvelopeKeys` over AWS KMS. Each owner's KMS key is named by the alias
`<KEYS_KMS_ALIAS_PREFIX><owner>`; creating that key and its alias is the
platform's, beside the owner itself. Erasure schedules the key's deletion: an
operator can cancel it for `KEYS_KMS_PENDING_WINDOW_DAYS`, and the generations
answer `KeyErased` (`pending_deletion`) from the first moment.

| KMS request                          | Made by     | With                                                                      |
| ------------------------------------ | ----------- | ------------------------------------------------------------------------- |
| `GenerateDataKeyWithoutPlaintext`    | `provision` | the owner's alias, `KeySpec: AES_256`, context `{ owner, keyId }`         |
| `Decrypt`                            | `rootKey`   | the owner's alias as `KeyId`, context `{ owner, keyId }`                  |
| `DescribeKey`, `ScheduleKeyDeletion` | `erase`     | the alias resolved to its key id, `PendingWindowInDays` from the variable |

The plaintext `Decrypt` answers is imported as the root and zeroed; it never
leaves the adapter. Credentials are the AWS SDK's default chain: a workload
identity, an instance profile or `AWS_*` variables. The IAM policy a
deployment grants is `kms:Decrypt` and `kms:GenerateDataKeyWithoutPlaintext`
on the owners' keys, and `kms:DescribeKey` and `kms:ScheduleKeyDeletion` to
whatever erases. The encryption context can condition every one of them
(`kms:EncryptionContext:owner`).

### Configuration

| Variable                       | Default                  | Pinned by           | Meaning                                                            |
| ------------------------------ | ------------------------ | ------------------- | ------------------------------------------------------------------ |
| `KEYS_KMS_REGION`              | required                 | —                   | the AWS region of the owners' keys                                 |
| `KEYS_KMS_ALIAS_PREFIX`        | required                 | —                   | an owner's alias is this prefix and the owner, `alias/tenant-` say |
| `KEYS_KMS_ENDPOINT`            | AWS's own for the region | `endpoint`          | a KMS-compatible emulator or a VPC endpoint; an absolute URL       |
| `KEYS_CACHE_TTL_MS`            | `300000` (five minutes)  | `cacheTtlMs`        | how long an unwrapped root is kept; `0` keeps nothing              |
| `KEYS_KMS_PENDING_WINDOW_DAYS` | `30` (AWS's own)         | `pendingWindowDays` | the days a scheduled deletion can be cancelled, `7` to `30`        |

The TTL is measured against the injected `Clock`, which `start` seeds from its
`clock` option, so a spec passes a fake clock there.

**The TTL is the one trade.** A process asks KMS once per generation per TTL,
and a process that did not erase an owner serves its keys until they expire.
The process that erased forgets them at once. Every generation answers
`KeyErased` from the moment its deletion is scheduled; the pending window only
bounds how long an operator can still cancel it.

## transitKeys()

```ts
import { transitJwtLogin, transitKeys } from "@btravstack/keys/transit";

export const TransitKeys = Module("ReferenceTransitKeys")({
  imports: [transitKeys()],
  provides: [transitJwtLogin()],
  exports: [EnvelopeKeys],
});
```

`transitKeys(options?)` from `@btravstack/keys/transit` answers a `Module`
providing `EnvelopeKeys` over the Transit secrets engine of OpenBao or
HashiCorp Vault, through the platform's `fetch`. Each owner's Transit key is
named `<KEYS_TRANSIT_KEY_PREFIX><owner>` and **created with `derived=true`**;
creating it is the platform's, beside the owner itself.

| Transit request                                | Made by     | With                                         |
| ---------------------------------------------- | ----------- | -------------------------------------------- |
| `GET keys/<key>`, `POST datakey/wrapped/<key>` | `provision` | `bits: 256`, context `["<owner>","<keyId>"]` |
| `POST decrypt/<key>`                           | `rootKey`   | the blob as `ciphertext`, the same context   |
| `POST keys/<key>/config`, `DELETE keys/<key>`  | `erase`     | `deletion_allowed: true`, then the deletion  |

- **The derivation context binds the blob.** A derived key encrypts under a
  key derived from the context, so a blob presented for another key id, or
  under another owner's key, fails authentication. A key that is not derived
  ignores the context, so `provision` reads the key first and answers
  `KeysUnavailable` rather than make a generation nothing binds.
- **Erasure is immediate and final.** There is no pending window: the key is
  deleted, and every generation answers `KeyErased` (`not_found`) from then
  on. A key an operator soft-deleted on OpenBao answers `pending_deletion`
  until it is restored or deleted.
- **The owner is a key name.** `<prefix><owner>` must be letters, digits,
  `_`, `-` and `.`, starting and ending with a letter, a digit or `_`;
  anything else is `KeysUnavailable` with nothing sent.
- **The plaintext `decrypt` answers** is imported as the root and zeroed; it
  never leaves the adapter. The address must be `https:`, or on a loopback
  host, unless `allowInsecureAddress` is pinned: the token and every unwrapped
  key cross that connection. A redirect is never followed.

The policy a deployment grants is `update` on `<mount>/datakey/wrapped/<key>`
and `<mount>/decrypt/<key>` and `read` on `<mount>/keys/<key>`, and to
whatever erases, `update` on `<mount>/keys/<key>/config` and `delete` on
`<mount>/keys/<key>`.

### The token

`transitKeys()` needs `TransitToken`, a port the root provides, so a graph
that names no token does not compile. Its one method, `token(owner)`, is asked
before every request with the owner the request is about, and answers
`AsyncResult<string, TransitTokenUnavailable>`.

| Provider             | The token is                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| `transitTokenFile()` | what `KEYS_TRANSIT_TOKEN_FILE` holds, read for every request: an agent's sink, a projected volume |
| `transitJwtLogin()`  | answered by `POST auth/<mount>/login` with `{ role, jwt }`: the Kubernetes or the JWT auth method |

`transitJwtLogin(options?)` presents the pod's service-account token by
default. It keeps the token until a minute before its lease ends (half the
lease, if that is shorter), then logs in again with the JWT as the file holds
it by then; callers asking during a login share it, and a failed login is
never kept. A token the server revokes before its lease ends is used until
then, each request answering `KeysUnavailable`.

A provider of the application's own scopes access per owner: it answers, for
each owner, a token whose policy covers that owner's key alone.

```ts
import { TransitToken, type TransitTokenService } from "@btravstack/keys/transit";

declare const perOwner: TransitTokenService;

export const ScopedKeys = Module("ReferenceScopedKeys")({
  imports: [transitKeys()],
  provides: [Provider(TransitToken)({ inject: {}, value: perOwner })],
  exports: [EnvelopeKeys],
});
```

A token that cannot be obtained, and one the server refuses (`403`), are
`KeysUnavailable`, never an erasure.

### Configuration

| Variable                      | Default                          | Pinned by    | Meaning                                                      |
| ----------------------------- | -------------------------------- | ------------ | ------------------------------------------------------------ |
| `KEYS_TRANSIT_ADDRESS`        | required                         | —            | the server's address, `https://openbao.internal:8200` say    |
| `KEYS_TRANSIT_KEY_PREFIX`     | required                         | —            | an owner's key is this prefix and the owner, `tenant-` say   |
| `KEYS_TRANSIT_MOUNT`          | `transit`                        | `mount`      | where the Transit engine is mounted                          |
| `KEYS_TRANSIT_TIMEOUT_MS`     | `10000`                          | `timeoutMs`  | how long one request may take before it is `KeysUnavailable` |
| `KEYS_CACHE_TTL_MS`           | `300000` (five minutes)          | `cacheTtlMs` | how long an unwrapped root is kept; `0` keeps nothing        |
| `KEYS_TRANSIT_TOKEN_FILE`     | required by `transitTokenFile()` | —            | the file holding the token                                   |
| `KEYS_TRANSIT_LOGIN_ROLE`     | required by `transitJwtLogin()`  | —            | the role to log in as                                        |
| `KEYS_TRANSIT_LOGIN_MOUNT`    | `kubernetes`                     | `mount`      | the auth method's mount                                      |
| `KEYS_TRANSIT_LOGIN_JWT_FILE` | the pod's service-account token  | `jwtFile`    | the file holding the JWT presented, read at each login       |

`allowInsecureAddress` is an option of `transitKeys()` and of
`transitJwtLogin()`, never a variable: its silent change is a security
regression. The TTL trades the same two things as on KMS: a `decrypt` per
generation per process per TTL, against how long a process that did not erase
an owner keeps serving its keys.

## Observation

Every request to the service is reported to `Observers` as `component: "keys"`, with
`name` and the `operation` attribute `unwrap`, `provision` or `erase`, and the
owner and key id as details (`btravstack.keys.owner`, `btravstack.keys.key_id`),
never dimensions. A key served from memory reports nothing.

| Answer            | Settles                                                  |
| ----------------- | -------------------------------------------------------- |
| a key, a blob, ok | `ok`, `result: "ok"`                                     |
| `KeyErased`       | `ok`, `result: "erased"`, `reason` as in the table above |
| `KeysUnavailable` | `error`, `result: "error"`, with the error as `cause`    |

An erased generation is the answer erasure exists to give, so it is counted
rather than written as a fault line; `KeysUnavailable` is what pages somebody.

## What it leaves out

- **No health check.** A probe would be a request per probe per pod, paid on
  KMS, and an owner's key being unusable is an answer, not a fault.
- **No in-process adapter.** A key service inside the process has no custody
  and no erasure. Specs run against a real one; this package's own run against
  LocalStack's KMS and an OpenBao container.
- **No custody store.** Where `wrapped` lives, and which generation is
  current, are the application's.
- **No per-owner AWS credentials.** `kmsKeys()` reaches KMS on the SDK's
  default chain; scoping per owner is `TransitToken`'s on Transit.
