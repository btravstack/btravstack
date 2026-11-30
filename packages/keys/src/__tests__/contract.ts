import { P, allAsync } from "unthrown";
import { describe, expect } from "vitest";

import { deriveKey } from "../derive.js";
import { EnvelopeKeys, KeyErased, KeysUnavailable, type KeyGeneration } from "../keys.js";
import { signature, type ContractIt } from "./test-fixtures.js";

/**
 * What `EnvelopeKeys` promises whichever key-management service is behind it,
 * written once: each adapter's spec runs these against its own real backend.
 * `erased` is the reason that backend gives a generation once `erase` has run.
 */
export const envelopeKeysContract = (
  it: ContractIt,
  backend: { readonly erased: KeyErased["reason"] },
): void => {
  describe("provision", () => {
    it("should answer a wrapped generation of the owner and key id", async ({
      keys,
      env,
      owner,
    }) => {
      // GIVEN an owner with a key
      const { owner: id } = await owner();

      // WHEN a generation is provisioned
      const provisioned = await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).provision(id, "k1"));

      // THEN it is the blob to keep, for that owner and key id
      expect(provisioned).toBeOkWith({ owner: id, keyId: "k1", wrapped: expect.any(Uint8Array) });
    });

    it("should unwrap to the same root key in another process", async ({ keys, env, owner }) => {
      // GIVEN a generation provisioned in one graph
      const { owner: id } = await owner();
      const signed = (generation: KeyGeneration) =>
        keys({ env }, (ctx) =>
          ctx
            .get(EnvelopeKeys)
            .rootKey(generation)
            .flatMap((root) => deriveKey(root, PURPOSE, SIGNING))
            .flatMap(signature),
        );

      // WHEN two separate graphs unwrap it and derive from it
      const both = await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).provision(id, "k1")).flatMap(
        (generation) => allAsync([signed(generation), signed(generation)]),
      );

      // THEN both hold the same key
      expect(both.map(([a, b]) => a === b)).toBeOkWith(true);
    });

    it("should answer erased for an owner with no key", async ({ keys, env }) => {
      // GIVEN an owner nobody created a key for
      const id = "nobody";

      // WHEN a generation is provisioned
      const provisioned = await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).provision(id, "k1"));

      // THEN no generation can be made
      expect(provisioned).toBeErrWith(
        new KeyErased({ owner: id, keyId: "k1", reason: "not_found" }),
      );
    });
  });

  describe("rootKey", () => {
    it("should answer a non-extractable HKDF key", async ({ keys, env, owner }) => {
      // GIVEN a provisioned generation
      const { owner: id } = await owner();

      // WHEN it is unwrapped
      const root = await keys({ env }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .provision(id, "k1")
          .flatMap((generation) => ctx.get(EnvelopeKeys).rootKey(generation)),
      );

      // THEN it is a root to derive from, which nothing can export
      expect(root).toBeOkWith(
        expect.objectContaining({
          algorithm: { name: "HKDF" },
          extractable: false,
          usages: expect.arrayContaining(["deriveKey", "deriveBits"]),
        }),
      );
    });

    it("should keep an unwrapped key for the TTL", async ({
      keys,
      env,
      owner,
      observations,
      clock,
    }) => {
      // GIVEN a generation unwrapped once
      const { owner: id } = await owner();

      // WHEN it is asked again just before the TTL
      const answers = await keys({ env, cacheTtlMs: 1_000 }, (ctx) => {
        const service = ctx.get(EnvelopeKeys);
        return service.provision(id, "k1").flatMap((generation) =>
          service.rootKey(generation).flatMap((first) =>
            clock
              .advance(999)
              .flatMap(() => service.rootKey(generation))
              .map((second) => first === second),
          ),
        );
      });

      // THEN the service was asked once, and the same key answered twice
      expect(
        answers.map((same) => ({
          same,
          unwraps: observations.filter(({ operation }) => operation.name === "unwrap").length,
        })),
      ).toBeOkWith({ same: true, unwraps: 1 });
    });

    it("should unwrap again once the TTL has passed", async ({
      keys,
      env,
      owner,
      observations,
      clock,
    }) => {
      // GIVEN a generation unwrapped once
      const { owner: id } = await owner();

      // WHEN it is asked again at the TTL
      const answers = await keys({ env, cacheTtlMs: 1_000 }, (ctx) => {
        const service = ctx.get(EnvelopeKeys);
        return service.provision(id, "k1").flatMap((generation) =>
          service
            .rootKey(generation)
            .flatMap(() => clock.advance(1_000))
            .flatMap(() => service.rootKey(generation)),
        );
      });

      // THEN the service was asked twice
      expect(
        answers.map(
          () => observations.filter(({ operation }) => operation.name === "unwrap").length,
        ),
      ).toBeOkWith(2);
    });

    it("should keep nothing with a TTL of zero", async ({ keys, env, owner, observations }) => {
      // GIVEN a cache that keeps nothing
      const { owner: id } = await owner();

      // WHEN one generation is asked, then another, then the first again
      const answers = await keys({ env, cacheTtlMs: 0 }, (ctx) => {
        const service = ctx.get(EnvelopeKeys);
        return allAsync([service.provision(id, "k1"), service.provision(id, "k2")]).flatMap(
          ([first, second]) =>
            service
              .rootKey(first)
              .flatMap(() => service.rootKey(second))
              .flatMap(() => service.rootKey(first)),
        );
      });

      // THEN the service was asked each time
      expect(
        answers.map(
          () => observations.filter(({ operation }) => operation.name === "unwrap").length,
        ),
      ).toBeOkWith(3);
    });

    it("should share one request between concurrent callers", async ({
      keys,
      env,
      owner,
      observations,
    }) => {
      // GIVEN a provisioned generation nobody has unwrapped
      const { owner: id } = await owner();

      // WHEN two callers ask for it at once
      const answers = await keys({ env }, (ctx) => {
        const service = ctx.get(EnvelopeKeys);
        return service
          .provision(id, "k1")
          .flatMap((generation) =>
            allAsync([service.rootKey(generation), service.rootKey(generation)]),
          );
      });

      // THEN the service was asked once, and both have the same key
      expect(
        answers.map(([a, b]) => ({
          same: a === b,
          unwraps: observations.filter(({ operation }) => operation.name === "unwrap").length,
        })),
      ).toBeOkWith({ same: true, unwraps: 1 });
    });

    it("should keep two generations provisioned under one key id apart", async ({
      keys,
      env,
      owner,
    }) => {
      // GIVEN one key id provisioned twice, as a retried onboarding would
      const { owner: id } = await owner();

      // WHEN both are unwrapped in one graph
      const signatures = await keys({ env }, (ctx) => {
        const service = ctx.get(EnvelopeKeys);
        const signed = (generation: KeyGeneration) =>
          service
            .rootKey(generation)
            .flatMap((root) => deriveKey(root, PURPOSE, SIGNING))
            .flatMap(signature);
        return service
          .provision(id, "k1")
          .flatMap((first) =>
            service
              .provision(id, "k1")
              .flatMap((second) =>
                signed(first).flatMap((a) => signed(second).map((b) => a === b)),
              ),
          );
      });

      // THEN each answers its own root, not the one cached first
      expect(signatures).toBeOkWith(false);
    });

    it("should answer erased when the owner has no key", async ({ keys, env, owner }) => {
      // GIVEN a generation of one owner
      const { owner: id } = await owner();

      // WHEN it is presented as an owner's nobody created a key for
      const root = await keys({ env }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .provision(id, "k1")
          .flatMap((generation) =>
            ctx.get(EnvelopeKeys).rootKey({ ...generation, owner: "nobody" }),
          ),
      );

      // THEN it is erased
      expect(root).toBeErrWith(
        new KeyErased({ owner: "nobody", keyId: "k1", reason: "not_found" }),
      );
    });

    it("should refuse a generation presented under another key id", async ({
      keys,
      env,
      owner,
    }) => {
      // GIVEN the generation of key id k1
      const { owner: id } = await owner();

      // WHEN it is presented as key id k2
      const root = await keys({ env }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .provision(id, "k1")
          .flatMap((generation) => ctx.get(EnvelopeKeys).rootKey({ ...generation, keyId: "k2" })),
      );

      // THEN the service refuses it, rather than a key being answered
      expect(root).toBeErrWith(new KeyErased({ owner: id, keyId: "k2", reason: "refused" }));
    });

    it("should refuse a generation presented under another owner", async ({ keys, env, owner }) => {
      // GIVEN the generation of one owner, and a second owner with a key of its own
      const first = await owner();
      const second = await owner();

      // WHEN it is presented as the second owner's
      const root = await keys({ env }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .provision(first.owner, "k1")
          .flatMap((generation) =>
            ctx.get(EnvelopeKeys).rootKey({ ...generation, owner: second.owner }),
          ),
      );

      // THEN the second owner's key refuses it
      expect(root).toBeErrWith(
        new KeyErased({ owner: second.owner, keyId: "k1", reason: "refused" }),
      );
    });

    it("should refuse a blob the service never wrapped", async ({ keys, env, owner }) => {
      // GIVEN an owner with a key, and bytes that are no generation of it
      const { owner: id } = await owner();
      const wrapped = new Uint8Array(200).fill(7);

      // WHEN they are presented as one
      const root = await keys({ env }, (ctx) =>
        ctx.get(EnvelopeKeys).rootKey({ owner: id, keyId: "k1", wrapped }),
      );

      // THEN the service refuses them
      expect(root).toBeErrWith(new KeyErased({ owner: id, keyId: "k1", reason: "refused" }));
    });

    it("should answer unavailable when the service cannot be reached", async ({
      keys,
      unreachable,
    }) => {
      // GIVEN an address nothing listens on
      const env = unreachable;

      // WHEN a generation is unwrapped
      const root = await keys({ env }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .rootKey({ owner: "o", keyId: "k1", wrapped: new Uint8Array([1, 2, 3]) }),
      );

      // THEN it is an outage, not an erasure
      expect(root).toBeErrWith(
        expect.objectContaining({ constructor: KeysUnavailable, operation: "unwrap", owner: "o" }),
      );
    });
  });

  describe("erase", () => {
    it("should erase every generation of the owner, cached ones included", async ({
      keys,
      env,
      owner,
    }) => {
      // GIVEN two generations of an owner, both unwrapped and kept
      const { owner: id } = await owner();

      // WHEN the owner is erased and both are asked again
      const answers = await keys({ env }, (ctx) => {
        const service = ctx.get(EnvelopeKeys);
        return allAsync([service.provision(id, "k1"), service.provision(id, "k2")]).flatMap(
          (generations) =>
            allAsync(generations.map((generation) => service.rootKey(generation)))
              .flatMap(() => service.erase(id))
              .flatMap(() =>
                allAsync(
                  generations.map((generation) =>
                    service
                      .rootKey(generation)
                      .map((): string => "kept")
                      .recoverErrCases((matcher) =>
                        matcher
                          .with(P.tag("KeyErased"), ({ reason }) => reason)
                          .with(P.tag("KeysUnavailable"), () => "unavailable"),
                      ),
                  ),
                ),
              ),
        );
      });

      // THEN each is erased
      expect(answers).toBeOkWith([backend.erased, backend.erased]);
    });

    it("should leave another owner's generations readable", async ({ keys, env, owner }) => {
      // GIVEN two owners, each with a generation
      const erased = await owner();
      const kept = await owner();

      // WHEN one is erased and the other's generation is unwrapped by another process
      const root = await keys({ env }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .provision(kept.owner, "k1")
          .flatTap(() => ctx.get(EnvelopeKeys).erase(erased.owner)),
      ).flatMap((generation) => keys({ env }, (ctx) => ctx.get(EnvelopeKeys).rootKey(generation)));

      // THEN it still answers its key
      expect(root).toBeOk();
    });

    it("should answer ok for an owner already erased", async ({ keys, env, owner }) => {
      // GIVEN an owner erased once
      const { owner: id } = await owner();

      // WHEN it is erased again
      const erased = await keys({ env }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .erase(id)
          .flatMap(() => ctx.get(EnvelopeKeys).erase(id)),
      );

      // THEN erasure is idempotent
      expect(erased).toBeOk();
    });

    it("should answer ok for an owner with no key", async ({ keys, env }) => {
      // GIVEN an owner nobody created a key for
      const id = "nobody";

      // WHEN it is erased
      const erased = await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).erase(id));

      // THEN there is nothing left to erase
      expect(erased).toBeOk();
    });

    it("should answer unavailable when the service cannot be reached", async ({
      keys,
      unreachable,
    }) => {
      // GIVEN an address nothing listens on
      const env = unreachable;

      // WHEN an owner is erased
      const erased = await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).erase("o"));

      // THEN it is an outage
      expect(erased).toBeErrWith(
        expect.objectContaining({ constructor: KeysUnavailable, operation: "erase", owner: "o" }),
      );
    });
  });

  describe("observation", () => {
    it("should settle an erased generation as an ordinary answer", async ({
      keys,
      env,
      owner,
      observations,
    }) => {
      // GIVEN a generation presented for an owner with no key
      const { owner: id } = await owner();

      // WHEN it is unwrapped
      await keys({ env }, (ctx) =>
        ctx
          .get(EnvelopeKeys)
          .provision(id, "k1")
          .flatMap((generation) =>
            ctx.get(EnvelopeKeys).rootKey({ ...generation, owner: "nobody" }),
          ),
      );

      // THEN the unwrap is counted as erased, with no fault
      expect(observations.at(-1)).toEqual({
        operation: {
          component: "keys",
          name: "unwrap",
          attributes: { operation: "unwrap" },
          details: { "btravstack.keys.owner": "nobody", "btravstack.keys.key_id": "k1" },
        },
        settled: { outcome: "ok", attributes: { result: "erased", reason: "not_found" } },
      });
    });

    it("should settle a provisioned generation as ok", async ({
      keys,
      env,
      owner,
      observations,
    }) => {
      // GIVEN an owner with a key
      const { owner: id } = await owner();

      // WHEN a generation is provisioned
      await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).provision(id, "k1"));

      // THEN the one operation reported is the provisioning, ok
      expect(observations).toEqual([
        {
          operation: {
            component: "keys",
            name: "provision",
            attributes: { operation: "provision" },
            details: { "btravstack.keys.owner": id, "btravstack.keys.key_id": "k1" },
          },
          settled: { outcome: "ok", attributes: { result: "ok" } },
        },
      ]);
    });

    it("should settle an outage as an error", async ({ keys, unreachable, observations }) => {
      // GIVEN an address nothing listens on
      const env = unreachable;

      // WHEN an owner is erased
      await keys({ env }, (ctx) => ctx.get(EnvelopeKeys).erase("o"));

      // THEN the erase is a fault, carrying its cause
      expect(observations).toEqual([
        {
          operation: {
            component: "keys",
            name: "erase",
            attributes: { operation: "erase" },
            details: { "btravstack.keys.owner": "o" },
          },
          settled: {
            outcome: "error",
            attributes: { result: "error" },
            cause: expect.any(KeysUnavailable),
          },
        },
      ]);
    });
  });
};

const SIGNING = { algorithm: { name: "HMAC", hash: "SHA-256" }, usages: ["sign"] } as const;
const PURPOSE = { namespace: "tests", purpose: "sign", version: 1 };
