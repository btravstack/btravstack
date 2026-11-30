# AGENTS.md — @btravstack/keys

Envelope keys for a multi-tenant service: an `EnvelopeKeys` port an
application depends on for one root key per owner, in generations, wrapped by
a key of that owner the key-management service holds; `kmsKeys()` providing it
over AWS KMS and `transitKeys()` over the Transit engine of OpenBao or
HashiCorp Vault; and `deriveKey`, giving each purpose a key of its own. The
root `AGENTS.md` is the authoritative spec.

## Public surface

The exports are `src/index.ts`, `src/kms.ts` (`@btravstack/keys/kms`) and
`src/transit.ts` (`@btravstack/keys/transit`), each with its TSDoc;
`docs/reference/keys.md` is the reader's page and
`docs/how-to/keep-envelope-keys-per-owner.md` the recipe.

## Decisions

- **A package of its own, not a `storage` subpath.** Keys protect Temporal
  payloads as much as stored objects, so a consumer sealing payloads would
  have depended on the object-storage port to get them, and `storage`'s
  surface would have grown a second concern. `config` and `core` know no
  vendor. The root entry (the port, the errors, `deriveKey`) needs no SDK;
  each adapter is behind its own subpath, `@aws-sdk/client-kms` an optional
  peer only `/kms` imports. `/transit` speaks HTTP through the platform's
  `fetch` and adds no dependency.
- **The port names no service.** An application depends on `EnvelopeKeys` and
  its two errors; which adapter the root imports is the deployment's.
  `KeyErased.reason` is defined by what an operator can still do (`disabled`:
  switch it back on; `pending_deletion`: restore it; `not_found`: nothing;
  `refused`: the blob is not this owner's or key id's), and each adapter maps
  its service's answers onto those four. The shared spec
  `src/__tests__/contract.ts` is the port's contract, run by both adapters
  against their real service.
- **Two adapters, one core.** `src/envelope.ts` holds what is not the
  service's: the cache, the single flight, the observation and its settle
  mapping, the HKDF import and the zeroing. An adapter is three requests
  (`unwrap`, `wrap`, `erase`) and its configuration. The core is internal: a
  third adapter belongs in this package, behind a subpath of its own.
- **One port, not the cache/storage pair.** As in `oauth-client`, what is
  observed is a request to the service, which only the real adapter makes: a
  key served from memory reports nothing, so there is no wrapper for a second
  port to separate.
- **The caller hands the generation in.** `rootKey` takes the wrapped blob
  with its owner and key id rather than reading a custody store: the blob is
  not secret and its home varies (a mounted Secret, a file, an object, a row),
  so a store port would have been a second adapter to write for no
  protection. `provision` answers the blob for the application to keep.
- **A blob is bound to `{ owner, keyId }` by the service, never by the
  adapter comparing fields.** One presented under another key id, or another
  owner, is `KeyErased` with `reason: "refused"`, never another key.
  - KMS: the encryption context binds both, and `Decrypt` names the owner's
    alias as its `KeyId`. Another key id fails the context
    (`InvalidCiphertextException`), another owner the key
    (`IncorrectKeyException`). LocalStack proves both.
  - Transit: the owner's key is created with `derived=true`, and the
    derivation context is `["<owner>","<keyId>"]`; another key id derives
    another key and another owner asks another key, and both fail
    authentication. A key that is not derived ignores the context it is
    handed, silently, so `provision` reads the key and refuses one that is
    not. `associated_data` would bind as well, but HashiCorp Vault's `datakey`
    does not take it, and the adapter keeps to what both servers answer.
- **Erased is an answer.** Everything an adapter does not recognise as an
  erasure is `KeysUnavailable`, never cached: a permission refusal, a missing
  mount, a timeout. It settles `ok` with `result: "erased"`, the root's "an
  ordinary answer is not a fault line".
  - KMS: `DisabledException`, `KMSInvalidStateException`, `NotFoundException`,
    `InvalidCiphertextException` and `IncorrectKeyException`.
    `KMSInvalidStateException` is read as pending deletion: for a key in a
    custom key store it can also mean a disconnected store, which this adapter
    cannot tell apart.
  - Transit: a `400` whose sentence is one of those in `transit.ts`'s
    `ERASED`. The engine answers every refusal `400` with prose, so the
    sentences are the contract; the specs pin each against the real server,
    and an unrecognised one fails safe to `KeysUnavailable`.
- **Erasure is one key deletion.**
  - KMS: `DescribeKey` then `ScheduleKeyDeletion`. The second takes a key id
    or ARN, never an alias (LocalStack accepts one; AWS does not). A missing
    alias, or a key already pending deletion, answers `Ok`, so erasing twice
    is idempotent. The pending window is configuration, not an argument: the
    port takes no default behind it, and the window is a deployment's policy.
  - Transit: `deletion_allowed` is set on the key, then the key is deleted,
    at once and for good; a key already gone answers `Ok`. OpenBao's soft
    delete is not what `erase` calls, because Vault has none and a restorable
    erasure would be a second meaning for one method; an operator who
    soft-deletes a key is still answered `KeyErased` (`pending_deletion`).
- **The Transit token is a declared dependency.** `transitKeys()` needs
  `TransitToken`, which the root supplies: `transitTokenFile()` (a file an
  agent or a projected volume keeps fresh), `transitJwtLogin()` (the
  Kubernetes or the JWT auth method, the pod's service-account token by
  default) or a provider of the application's own. The token is asked before
  every request with the owner the request is about, so a provider can scope
  each owner's access to a token whose policy covers that owner's key alone;
  the adapter reads no ambient variable for it. A token that cannot be
  obtained, and a `403`, are `KeysUnavailable`.
- **The cache is per generation, for a TTL, single-flight.** A generation is
  its owner, its key id and its blob: provisioning one key id twice (a retried
  onboarding) makes two roots, and keying on the id alone would answer the
  first for the second. Callers asking
  while a generation is being unwrapped share that `AsyncResult`; only an
  `Ok` is kept. Expired entries are swept whenever a new one is kept, so the
  map holds the generations used within one TTL. `erase` forgets the owner's
  entries in this process; an unwrap the service answered before the deletion
  may still be kept until it expires, exactly as in every other process, which
  is why the TTL is documented as the erasure latency.
- **The root is an HKDF key, never an encryption key.** It is imported
  non-extractable with `deriveKey`/`deriveBits` only, and the plaintext the
  service answered is zeroed once imported. `deriveKey` uses an empty salt
  (the root is uniformly random, RFC 5869 §3.1) and refuses a segment with a
  `/`, so `info` is unambiguous.
- **Where the service is, and how an owner's key is named, are required
  variables with no option.** `KEYS_KMS_REGION` and `KEYS_KMS_ALIAS_PREFIX`,
  `KEYS_TRANSIT_ADDRESS` and `KEYS_TRANSIT_KEY_PREFIX`: none has a default
  that could be right, and none is a value a test fixes differently from a
  deployment. The rest are pinned by options, each default stated.
  `KEYS_CACHE_TTL_MS` is the one variable both adapters read. KMS credentials
  are the SDK's default chain, the way a workload identity reaches a pod.
- **A Transit owner is a key name.** `<prefix><owner>` must match the
  engine's own rule for one, or nothing is sent: an owner can never spell
  another path. A cleartext address off loopback is refused at boot, and a
  redirect is never followed, since either would carry the token elsewhere.

## Deliberately not here

- **No health check.** It would be a request per probe per pod, paid on KMS,
  and an unusable owner key is an answer, not a fault.
- **No in-process adapter.** A process-local "key service" would be a
  deployment with no erasure and no custody, one import away from production.
  The specs run against LocalStack's KMS and an OpenBao container, one key
  under a UUID name per test.
- **No owner provisioning.** Creating an owner's key is the platform's,
  beside the owner itself; the how-to shows the calls for each service.
- **No "current generation".** Which key id encrypts next is the
  application's, recorded beside its ciphertexts.
- **No per-owner AWS credentials.** The KMS adapter keeps one client on the
  default chain. The SDK binds credentials to a client, so a session per owner
  is a pool of clients to bound and close, and how an owner maps to a session
  is a deployment's IAM design, which LocalStack does not enforce and so no
  spec here could prove. `TransitToken` is the shape it would take.
- **No Kubernetes cluster in the specs.** `transitJwtLogin()` is proven
  against the JWT auth method, whose login request and answer the Kubernetes
  method shares; the Kubernetes method's own token review is not exercised.

Observation: see the root `AGENTS.md`, **Observability is a set port, never a flag**.

Keys use `webcrypto.CryptoKey` from `node:crypto`, including cached and derived
keys. A Node consumer need not include the DOM library; the external consumer
gate compiles key derivation and encryption with `lib: ["ES2024"]`.
