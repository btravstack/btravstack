import { describe, expect, it } from "vitest";

import { createFakeClock } from "./fake-clock.js";

describe("createFakeClock", () => {
  it("starts at 0 and only moves when advanced", async () => {
    const clock = createFakeClock();

    expect(clock.now().epochMilliseconds).toBe(0);
    await clock.advance(1_500);
    expect(clock.now().epochMilliseconds).toBe(1_500);
  });

  it("starts at the supplied instant", () => {
    const start = Temporal.Instant.fromEpochMilliseconds(1_000);

    expect(Temporal.Instant.compare(createFakeClock(start).now(), start)).toBe(0);
  });

  it("leaves a sleep pending until its deadline passes", async () => {
    const clock = createFakeClock();
    let woke = false;
    void clock.sleep(5_000).then(() => {
      woke = true;
    });

    await clock.advance(4_999);
    expect(woke).toBe(false);

    await clock.advance(1);
    expect(woke).toBe(true);
  });

  it("moves by a fractional millisecond instead of throwing", async () => {
    // GIVEN a sleep due half a millisecond from now
    const clock = createFakeClock();
    let woke = false;
    void clock.sleep(0.5).then(() => {
      woke = true;
    });

    // WHEN the clock advances by that half millisecond
    await clock.advance(0.5);

    // THEN the sleep resolved and the clock stands at 500 microseconds
    expect({ woke, at: clock.now().epochNanoseconds }).toEqual({ woke: true, at: 500_000n });
  });

  it("resolves a non-positive sleep without waiting", async () => {
    await expect(createFakeClock().sleep(0)).toBeOkWith(undefined);
  });

  it("resolves immediately against an already-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(createFakeClock().sleep(30_000, controller.signal)).toBeOkWith(undefined);
  });

  it("cuts a pending sleep short when its signal aborts, and forgets it", async () => {
    const clock = createFakeClock();
    const controller = new AbortController();
    const sleeping = clock.sleep(30_000, controller.signal);

    controller.abort();
    await expect(sleeping).toBeOkWith(undefined);

    // The aborted sleeper is gone rather than merely resolved: advancing past
    // its original deadline must not try to resolve it a second time.
    await clock.advance(60_000);
    expect(clock.now().epochMilliseconds).toBe(60_000);
  });
});
