import { setTimeout } from "node:timers/promises";

import { Port } from "@btravstack/di";
import { fromSafePromise, type AsyncResult } from "unthrown";

export type ClockService = {
  readonly now: () => Temporal.Instant;
  readonly sleep: (ms: number, signal?: AbortSignal) => AsyncResult<void, never>;
};

/**
 * The time the application reads. `start` seeds it from `StartOptions.clock`
 * (default {@link systemClock}), so a provider injects it rather than reading
 * the wall clock, and a test's fake clock reaches every provider and unit.
 */
export class Clock extends Port("Clock")<ClockService> {}

const ignore = (): void => {};

/**
 * Holds the event loop open until `pending` settles. `systemClock`'s timers
 * are unref'd, so a deadline racing work that holds no handle of its own would
 * never fire: the process would simply end, with no report.
 */
export const heldOpen = <T, E>(pending: AsyncResult<T, E>): AsyncResult<T, E> => {
  const hold = setInterval(ignore, 2 ** 30);
  void Promise.resolve(pending).then(() => clearInterval(hold));
  return pending;
};

export const systemClock: ClockService = {
  now: () => Temporal.Now.instant(),
  sleep: (ms, signal) =>
    // `ref: false` because the kernel's sleeps happen during shutdown, and an
    // outstanding timer must not keep the event loop alive. An abort rejects,
    // and an aborted sleep is simply over.
    fromSafePromise(setTimeout(ms, undefined, { signal, ref: false }).catch(ignore)),
};
