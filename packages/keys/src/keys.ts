import type { webcrypto } from "node:crypto";

import { Port } from "@btravstack/di";
import { TaggedError, type AsyncResult } from "unthrown";

/**
 * One generation of an owner's root key, as it is kept: wrapped by the
 * owner's key in the key-management service, and bound there to `owner` and
 * `keyId`.
 *
 * `wrapped` is not secret — only the key-management service can unwrap it, and
 * only for this owner and this key id — so it may live wherever the
 * application keeps configuration: a mounted Secret, a file, an object store,
 * a database row. Its bytes are the adapter's own: a generation is unwrapped
 * by the adapter that provisioned it.
 */
export type KeyGeneration = {
  readonly owner: string;
  readonly keyId: string;
  readonly wrapped: Uint8Array;
};

/**
 * The key-management service will not unwrap the generation: the owner's key
 * is switched off (`disabled`), deleted while an operator can still restore
 * it (`pending_deletion`), gone or never made (`not_found`), or it refused
 * this blob under this owner and key id (`refused`). An answer, not an
 * outage: whatever the generation protected is erased.
 *
 * Each adapter documents what its service says for each reason; the first two
 * are the ones an operator can still undo.
 */
export class KeyErased extends TaggedError("KeyErased")<{
  readonly owner: string;
  readonly keyId: string;
  readonly reason: "disabled" | "pending_deletion" | "not_found" | "refused";
}> {
  override message = "the key generation is erased";
}

/**
 * The key-management service could not be asked: throttling, the network, a
 * credential or permission it refused, a server error. Transient or a
 * deployment mistake, never an erasure, so a later call asks again: a failure
 * is never cached.
 */
export class KeysUnavailable extends TaggedError("KeysUnavailable")<{
  readonly operation: "unwrap" | "provision" | "erase";
  readonly owner: string;
  readonly cause: unknown;
}> {
  override message = "the key-management service could not be asked";
}

export type EnvelopeKeysService = {
  /**
   * The generation's root key, unwrapped in memory: a non-extractable HKDF
   * key, to derive a key per purpose from with `deriveKey`. Kept for the
   * cache's TTL; callers asking while it is being unwrapped share one request.
   * A blob handed in for another owner or key id is `KeyErased`, never
   * another generation's key.
   */
  readonly rootKey: (
    generation: KeyGeneration,
  ) => AsyncResult<webcrypto.CryptoKey, KeyErased | KeysUnavailable>;

  /**
   * A new generation under the owner's key, for the application to keep.
   * Rotation is provisioning another key id; the old generations stay
   * readable until the owner is erased.
   */
  readonly provision: (
    owner: string,
    keyId: string,
  ) => AsyncResult<KeyGeneration, KeyErased | KeysUnavailable>;

  /**
   * Every generation of the owner, erased at once: the service is told to
   * delete the owner's key, so from then on each generation answers
   * `KeyErased`. Erasing an owner already erased, or one that never had a
   * key, answers `Ok`.
   */
  readonly erase: (owner: string) => AsyncResult<void, KeysUnavailable>;
};

/**
 * The port an application depends on for per-owner envelope keys, whichever
 * key-management service the deployment runs: `kmsKeys()` from
 * `@btravstack/keys/kms` provides it over AWS KMS, `transitKeys()` from
 * `@btravstack/keys/transit` over the Transit engine of OpenBao or HashiCorp
 * Vault.
 */
export class EnvelopeKeys extends Port("EnvelopeKeys")<EnvelopeKeysService> {}
