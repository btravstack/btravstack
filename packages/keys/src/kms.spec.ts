import { ConfigInvalid, Env } from "@btravstack/config";
import { Clock, systemClock } from "@btravstack/core";
import { Module, Provider } from "@btravstack/di";
import { OkAsync, fromSafePromise } from "unthrown";
import { describe, expect } from "vitest";

import { envelopeKeysContract } from "./__tests__/contract.js";
import { kmsIt as it } from "./__tests__/test-fixtures.js";
import { EnvelopeKeys, KeyErased } from "./keys.js";
import { kmsKeys } from "./kms.js";

describe("kmsKeys", () => {
  envelopeKeysContract(it, { erased: "pending_deletion" });

  describe("a disabled key", () => {
    it("should answer erased to a provisioning", async ({ keys, env, owner }) => {
      // GIVEN an owner whose key is disabled
      const subject = await owner();
      await subject.disable();

      // WHEN a generation is provisioned
      const provisioned = await keys({ env }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(subject.owner, "k1"),
      );

      // THEN no generation can be made under it
      expect(provisioned).toBeErrWith(
        new KeyErased({ owner: subject.owner, keyId: "k1", reason: "disabled" }),
      );
    });

    it("should answer erased to an unwrap", async ({ keys, env, owner }) => {
      // GIVEN a generation whose owner's key is then disabled
      const subject = await owner();

      // WHEN it is unwrapped
      const root = await keys({ env }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(subject.owner, "k1"),
      )
        .flatTap(() => fromSafePromise(subject.disable()))
        .flatMap((generation) => keys({ env }, (ctx) => ctx.get(EnvelopeKeys).rootKey(generation)));

      // THEN it is erased
      expect(root).toBeErrWith(
        new KeyErased({ owner: subject.owner, keyId: "k1", reason: "disabled" }),
      );
    });
  });

  describe("a key pending deletion", () => {
    it("should answer erased to an unwrap", async ({ keys, env, owner }) => {
      // GIVEN a generation whose owner's key is then scheduled for deletion
      const subject = await owner();

      // WHEN it is unwrapped
      const root = await keys({ env }, (ctx) =>
        ctx.get(EnvelopeKeys).provision(subject.owner, "k1"),
      )
        .flatTap(() => fromSafePromise(subject.scheduleDeletion()))
        .flatMap((generation) => keys({ env }, (ctx) => ctx.get(EnvelopeKeys).rootKey(generation)));

      // THEN it is erased
      expect(root).toBeErrWith(
        new KeyErased({ owner: subject.owner, keyId: "k1", reason: "pending_deletion" }),
      );
    });

    it("should be what an erasure leaves, for the pending window", async ({ keys, env, owner }) => {
      // GIVEN an owner with a key
      const subject = await owner();

      // WHEN it is erased with a pending window of a week
      const erased = await keys({ env, pendingWindowDays: 7 }, (ctx) =>
        ctx.get(EnvelopeKeys).erase(subject.owner),
      );

      // THEN its key is pending deletion, for a week
      expect(
        await erased
          .toAsync()
          .flatMap(() => fromSafePromise(subject.metadata()))
          .map((key) => ({
            state: key?.KeyState,
            days: Math.round((Number(key?.DeletionDate) - Number(key?.CreationDate)) / 86_400_000),
          })),
      ).toBeOkWith({ state: "PendingDeletion", days: 7 });
    });
  });

  describe("configuration", () => {
    it("should build on AWS's own endpoint by default", async ({ env }) => {
      // GIVEN an environment that names no endpoint
      const { KEYS_KMS_ENDPOINT: _, ...aws } = env;

      // WHEN the graph is built from the defaults alone
      const built = await Module.scoped(
        Module("Defaults")({
          imports: [kmsKeys()],
          provides: [
            Provider(Env)({ inject: {}, value: aws }),
            Provider(Clock)({ inject: {}, value: systemClock }),
          ],
          exports: [EnvelopeKeys],
        }),
        (ctx) => OkAsync(Object.keys(ctx.get(EnvelopeKeys)).sort()),
      );

      // THEN it provides the port, without a request
      expect(built).toBeOkWith(["erase", "provision", "rootKey"]);
    });

    it("should refuse a pending window KMS does not accept", async ({ keys, env }) => {
      // GIVEN a pending window under KMS's minimum of a week
      const short = { ...env, KEYS_KMS_PENDING_WINDOW_DAYS: "5" };

      // WHEN the graph is built
      const built = await keys({ env: short }, (ctx) => ctx.get(EnvelopeKeys).erase("o"));

      // THEN the variable is named
      expect(built).toBeErrWith(
        expect.objectContaining({
          constructor: ConfigInvalid,
          message: expect.stringContaining("KEYS_KMS_PENDING_WINDOW_DAYS"),
        }),
      );
    });

    it("should refuse an endpoint that is not a URL", async ({ keys, env }) => {
      // GIVEN an endpoint that is not one
      const malformed = { ...env, KEYS_KMS_ENDPOINT: "localhost" };

      // WHEN the graph is built
      const built = await keys({ env: malformed }, (ctx) => ctx.get(EnvelopeKeys).erase("o"));

      // THEN the variable is named
      expect(built).toBeErrWith(
        expect.objectContaining({
          constructor: ConfigInvalid,
          message: expect.stringContaining("KEYS_KMS_ENDPOINT"),
        }),
      );
    });

    it("should refuse a pinned endpoint that is not a URL", async ({ keys, env }) => {
      // GIVEN an endpoint pinned by the composition root, not a URL
      const endpoint = "localhost";

      // WHEN the graph is built
      const built = await keys({ env, endpoint }, (ctx) => ctx.get(EnvelopeKeys).erase("o"));

      // THEN the variable it pins is named
      expect(built).toBeErrWith(
        expect.objectContaining({
          constructor: ConfigInvalid,
          message: expect.stringContaining("KEYS_KMS_ENDPOINT"),
        }),
      );
    });
  });
});
