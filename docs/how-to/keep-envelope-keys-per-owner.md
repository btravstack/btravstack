---
title: Keep envelope keys per owner
description: Give every tenant a root key of its own with @btravstack/keys — choose AWS KMS or OpenBao/Vault Transit, provision a generation under the tenant's key, derive a key per purpose, rotate by adding a generation, erase the tenant in one call, and size the cache TTL.
---

<!-- doctest: prelude
import { Module, Port, Provider } from "@btravstack/di";
import { Err, Ok, P, type AsyncResult } from "unthrown";
-->

# Keep envelope keys per owner

> **How-to.** A multi-tenant service encrypts each tenant's payloads and
> objects under keys of that tenant's own, so that erasing the tenant is
> deleting one key rather than finding every byte it ever wrote.
> `@btravstack/keys` keeps one root key per owner, in generations, wrapped by
> a key of that owner in the key-management service the deployment runs.

The surface is [the reference page](/reference/keys); this page is the order
to do things in.

## Choose an adapter

Everything below the composition root depends on `EnvelopeKeys` and reads the
same two errors, so the choice is the deployment's and is made in one import.

| Adapter                                     | Runs on                              | Erasing an owner                                     | Access                                      |
| ------------------------------------------- | ------------------------------------ | ---------------------------------------------------- | ------------------------------------------- |
| `kmsKeys()`, `@btravstack/keys/kms`         | AWS KMS                              | schedules the deletion, cancellable for 7 to 30 days | the AWS SDK's default credential chain      |
| `transitKeys()`, `@btravstack/keys/transit` | OpenBao or HashiCorp Vault's Transit | deletes the key at once, for good                    | a `TransitToken` provider the root composes |

An application that must run on both composes one root per deployment, each
importing its adapter; nothing else changes.

## Give each owner a key

**On AWS KMS**, each owner needs a symmetric KMS key under the alias
`<KEYS_KMS_ALIAS_PREFIX><owner>`. Create it where the owner is created, beside
whatever else onboarding provisions:

```sh
key=$(aws kms create-key --query KeyMetadata.KeyId --output text)
aws kms create-alias --alias-name "alias/tenant-$TENANT" --target-key-id "$key"
```

Compose the adapter, and set its two required variables:

```ts
import { EnvelopeKeys } from "@btravstack/keys";
import { kmsKeys } from "@btravstack/keys/kms";

export const Keys = Module("HowToKeys")({
  imports: [kmsKeys()],
  exports: [EnvelopeKeys],
});
```

```sh
KEYS_KMS_REGION=eu-west-3
KEYS_KMS_ALIAS_PREFIX=alias/tenant-
```

**On Transit**, each owner needs a key named `<KEYS_TRANSIT_KEY_PREFIX><owner>`
and created **derived**, which is what binds a generation to its owner and
key id; `provision` refuses a key that is not:

```sh
bao write -f "transit/keys/tenant-$TENANT" derived=true
```

Compose the adapter with where its token comes from. `transitJwtLogin()` logs
in with the pod's service-account token; `transitTokenFile()` reads a token an
agent keeps fresh:

```ts
import { transitJwtLogin, transitKeys } from "@btravstack/keys/transit";

export const TransitKeys = Module("HowToTransitKeys")({
  imports: [transitKeys()],
  provides: [transitJwtLogin()],
  exports: [EnvelopeKeys],
});
```

```sh
KEYS_TRANSIT_ADDRESS=https://openbao.internal:8200
KEYS_TRANSIT_KEY_PREFIX=tenant-
KEYS_TRANSIT_LOGIN_ROLE=documents
```

The role's policy allows `update` on `transit/datakey/wrapped/tenant-*` and
`transit/decrypt/tenant-*` and `read` on `transit/keys/tenant-*`; whatever
erases also needs `update` on `transit/keys/tenant-*` (its `config`) and
`delete`. An owner's name must be one Transit accepts in a key name: letters,
digits, `_`, `-` and `.`.

## Provision a generation

`provision(owner, keyId)` asks the service for a fresh data key under the
owner's key and answers only its wrapped form. Keep it with the key id; it is not
secret, so a mounted Secret, a file, an object or a row will do:

```ts
import { type KeyErased, type KeyGeneration, type KeysUnavailable } from "@btravstack/keys";

class Custody extends Port("HowToCustody")<{
  readonly keep: (generation: KeyGeneration) => AsyncResult<void, never>;
}> {}

class Onboarding extends Port("HowToOnboarding")<{
  readonly onboard: (owner: string) => AsyncResult<void, KeyErased | KeysUnavailable>;
}> {}

export const onboarding = Provider(Onboarding)({
  inject: { keys: EnvelopeKeys, custody: Custody },
  sync: ({ keys, custody }) => ({
    onboard: (owner) => keys.provision(owner, "k1").flatMap((generation) => custody.keep(generation)),
  }),
});
```

The key id names the generation everywhere it is used: store it beside every
ciphertext the generation's keys produce, so a reader knows which generation
to unwrap.

## Derive a key per purpose

Never encrypt with the root. Derive a key for each use, so each use has a key,
and a nonce budget, of its own:

```ts
import { deriveKey, type EnvelopeKeysService } from "@btravstack/keys";

declare const service: EnvelopeKeysService;
declare const generation: KeyGeneration;

const payloadKey = service.rootKey(generation).flatMap((root) =>
  deriveKey(root, { namespace: "payloads", purpose: "seal", version: 1 }, {
    algorithm: { name: "AES-GCM", length: 256 },
    usages: ["encrypt", "decrypt"],
  }),
);
```

`objects/seal/v1` and `payloads/seal/v1` are two unrelated keys from one
root. Raising `version` gives a purpose a new key without touching the root.

## Rotate

Rotation adds a generation: provision `k2`, and encrypt everything new with
it. Ciphertexts under `k1` stay readable, since `k1` is still wrapped by the
same key; re-encrypt them under `k2` at your own pace if a policy
requires it, then drop `k1` from custody. The service's own rotation of the
owner's key is independent, and safe to turn on: KMS keeps every backing key
it ever used for that key, and Transit every version, so old blobs still
unwrap. On Transit, raising `min_decryption_version` past a version, or
trimming it, erases the generations it wrapped.

## Erase an owner, in one call

```ts
declare const owner: string;

const erased = service.erase(owner);
```

`erase` deletes the owner's key: scheduled on KMS, at once on Transit. From
that moment the service refuses every generation of the owner, and `rootKey`
answers `KeyErased` for each one, so every ciphertext under any of them is
unreadable. There is no
data to find and delete; the wrapped blobs may stay where they are, since
nothing can unwrap them any more.

A caller turns `KeyErased` into "this owner is erased" for every reason it
carries (disabled, pending deletion, missing, refused):

```ts
const reading = service
  .rootKey(generation)
  .map((): "readable" | "erased" => "readable")
  .flatMapErrCases((matcher) =>
    matcher
      .with(P.tag("KeyErased"), () => Ok("erased" as const))
      .with(P.tag("KeysUnavailable"), (unavailable) => Err(unavailable)),
  );
```

`KeysUnavailable` stays an error: it is an outage (throttling, the network, a
permission), retried rather than reported as the owner gone.

On KMS, `KEYS_KMS_PENDING_WINDOW_DAYS` (`7` to `30`, default `30`) is how
long an operator can still cancel the deletion with
`aws kms cancel-key-deletion` and re-enable the key. It does not delay the
erasure: the key is unusable while it is pending. On Transit there is no such
window: the key is gone when `erase` answers, and no operator brings it back.

## Size the TTL

`KEYS_CACHE_TTL_MS` (default five minutes) is the one trade:

- **Requests to the service.** Each process unwraps each generation it uses
  once per TTL. With `P` processes and `G` generations in use, that is about
  `P × G × 86 400 000 / TTL` decrypt requests a day; at five minutes, 288 per
  generation per process.
- **Erasure latency.** The process that called `erase` forgets the owner's
  keys at once. Every other process keeps serving the keys it unwrapped until
  they expire, so the TTL is the longest an erased owner's data stays readable
  anywhere.

Raise it when the service's request quota or bill is the constraint, lower it
when an erasure must take effect faster; `0` asks the service on every call. A
spec pins it with the adapter's `cacheTtlMs` option and passes a fake clock as
`start`'s `clock`.
