import { fromSafePromise } from "unthrown";
import { describe, expect, it } from "vitest";

import { heldOpen, systemClock } from "./clock.js";

describe("systemClock", () => {
  it("reports a moving now", () => {
    // GIVEN the system clock
    // WHEN its now is read
    const before = systemClock.now();
    // THEN
    expect(before).toBeInstanceOf(Temporal.Instant);
    expect(before.epochMilliseconds).toBeGreaterThan(0);
  });

  it("sleeps for the requested duration", async () => {
    // GIVEN
    const before = systemClock.now();
    // WHEN
    await systemClock.sleep(20);
    // THEN
    expect(systemClock.now().since(before).total("milliseconds")).toBeGreaterThanOrEqual(15);
  });

  it("resolves early when the signal aborts, without rejecting", async () => {
    // GIVEN
    const controller = new AbortController();
    const before = systemClock.now();
    const sleeping = systemClock.sleep(5_000, controller.signal);
    // WHEN
    controller.abort();

    // THEN
    await expect(sleeping).toBeOkWith(undefined);
    expect(systemClock.now().since(before).total("milliseconds")).toBeLessThan(1_000);
  });

  it("resolves immediately when the signal is already aborted", async () => {
    // GIVEN an already-aborted signal
    // WHEN the clock sleeps on it
    // THEN
    await expect(systemClock.sleep(5_000, AbortSignal.abort())).toBeOkWith(undefined);
  });
});

describe("heldOpen", () => {
  it("holds the event loop open for exactly as long as the wait lasts", async () => {
    // GIVEN a wait that holds no handle of its own
    const waiting = Promise.withResolvers<void>();
    const timers = (): number =>
      process.getActiveResourcesInfo().filter((resource) => resource === "Timeout").length;
    const before = timers();

    // WHEN it is held open, then settles
    const held = heldOpen(fromSafePromise(waiting.promise));
    const during = timers() - before;
    waiting.resolve();
    await held;
    await new Promise((resolve) => setImmediate(resolve));

    // THEN one ref'd timer existed while it was pending, and none after
    expect({ during, after: timers() - before }).toEqual({ during: 1, after: 0 });
  });
});
