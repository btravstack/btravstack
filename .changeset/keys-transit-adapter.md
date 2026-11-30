---
"@btravstack/keys": minor
---

`EnvelopeKeys` has a second adapter, and the port no longer speaks one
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
