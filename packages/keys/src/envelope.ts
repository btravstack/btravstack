import { webcrypto } from "node:crypto";

import { Config } from "@btravstack/config";
import {
  observed,
  type ClockService,
  type Operation,
  type Settle,
  type Settled,
} from "@btravstack/core";
import { OkAsync, fromSafePromise, type AsyncResult, type FailureView } from "unthrown";

import {
  type KeyErased,
  type KeysUnavailable,
  type EnvelopeKeysService,
  type KeyGeneration,
} from "./keys.js";

/**
 * What an adapter asks its key-management service. The requests and what
 * each refusal means are the adapter's; the cache, the single flight, the
 * import and the observations are {@link envelopeKeys}'s, once for all of
 * them.
 */
export type KeyService = {
  /** The generation's root in the clear, which {@link envelopeKeys} imports and zeroes. */
  readonly unwrap: (
    generation: KeyGeneration,
  ) => AsyncResult<Uint8Array<ArrayBuffer>, KeyErased | KeysUnavailable>;
  /** A fresh 256-bit root wrapped for the owner and key id, never in the clear. */
  readonly wrap: (
    owner: string,
    keyId: string,
  ) => AsyncResult<Uint8Array, KeyErased | KeysUnavailable>;
  readonly erase: (owner: string) => AsyncResult<void, KeysUnavailable>;
};

/** `KEYS_CACHE_TTL_MS`, the one variable every adapter reads, pinned by its `cacheTtlMs`. */
export const cacheTtl = (pin: number | undefined) =>
  Config.pinned(pin, Config.integer("KEYS_CACHE_TTL_MS", { default: 300_000, min: 0 }));

type Observer = (operation: Operation) => Settle;
type Unwrapping = AsyncResult<webcrypto.CryptoKey, KeyErased | KeysUnavailable>;

/** `EnvelopeKeys` over one key-management service. */
export const envelopeKeys = (
  service: KeyService,
  cacheTtlMs: number,
  observers: readonly Observer[],
  clock: ClockService,
): EnvelopeKeysService => {
  const cached = new Map<
    string,
    {
      readonly owner: string;
      readonly root: webcrypto.CryptoKey;
      readonly keptAt: Temporal.Instant;
    }
  >();
  const fresh = (keptAt: Temporal.Instant): boolean =>
    clock.now().since(keptAt).total("milliseconds") < cacheTtlMs;
  const inFlight = new Map<string, Unwrapping>();

  const through = <T, E extends KeyErased | KeysUnavailable>(
    name: KeysUnavailable["operation"],
    owner: string,
    keyId: string | undefined,
    call: () => AsyncResult<T, E>,
  ): AsyncResult<T, E> =>
    observed(
      observers,
      {
        component: "keys",
        name,
        attributes: { operation: name },
        details: {
          "btravstack.keys.owner": owner,
          ...(keyId === undefined ? {} : { "btravstack.keys.key_id": keyId }),
        },
      },
      call,
      { ok: () => ({ outcome: "ok", attributes: { result: "ok" } }), failure: settled },
    );

  const unwrap = (entry: string, generation: KeyGeneration): Unwrapping => {
    const { owner, keyId } = generation;
    const unwrapping = through("unwrap", owner, keyId, () =>
      service
        .unwrap(generation)
        .flatMap((plaintext) =>
          fromSafePromise(
            webcrypto.subtle
              .importKey("raw", plaintext, "HKDF", false, ["deriveKey", "deriveBits"])
              .finally(() => plaintext.fill(0)),
          ),
        ),
    )
      .tap((root) => {
        inFlight.delete(entry);
        for (const [key, kept] of cached) if (!fresh(kept.keptAt)) cached.delete(key);
        cached.set(entry, { owner, root, keptAt: clock.now() });
      })
      .tapFailure(() => inFlight.delete(entry));
    inFlight.set(entry, unwrapping);
    return unwrapping;
  };

  return {
    rootKey: (generation) => {
      // The blob too: provisioning one key id twice makes two generations, never one.
      const entry = JSON.stringify([
        generation.owner,
        generation.keyId,
        Buffer.from(generation.wrapped).toString("base64"),
      ]);
      const hit = cached.get(entry);
      if (hit !== undefined && fresh(hit.keptAt)) return OkAsync(hit.root);
      cached.delete(entry);
      return inFlight.get(entry) ?? unwrap(entry, generation);
    },

    provision: (owner, keyId) =>
      through("provision", owner, keyId, () =>
        service.wrap(owner, keyId).map((wrapped) => ({ owner, keyId, wrapped })),
      ),

    erase: (owner) =>
      through("erase", owner, undefined, () => service.erase(owner)).tap(() => {
        for (const [key, kept] of cached) if (kept.owner === owner) cached.delete(key);
      }),
  };
};

/**
 * **An erased generation settles `ok` with `result: "erased"`, not `error`.**
 * Asking for a key that was erased is the answer erasure exists to give, so
 * it is counted rather than written as a fault line; `KeysUnavailable` is
 * what pages somebody.
 */
const settled = <T>(failure: FailureView<KeyErased | KeysUnavailable, T>): Settled =>
  failure.tag === "Err" && failure.error._tag === "KeyErased"
    ? { outcome: "ok", attributes: { result: "erased", reason: failure.error.reason } }
    : {
        outcome: "error",
        attributes: { result: "error" },
        cause: failure.tag === "Err" ? failure.error : failure.cause,
      };
