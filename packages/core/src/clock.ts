import { setTimeout } from "node:timers/promises";

import { fromSafePromise, type AsyncResult } from "unthrown";

export type Clock = {
  readonly now: () => number;
  readonly sleep: (ms: number, signal?: AbortSignal) => AsyncResult<void, never>;
};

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

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    // `ref: false` because the kernel's sleeps happen during shutdown, and an
    // outstanding timer must not keep the event loop alive. An abort rejects,
    // and an aborted sleep is simply over.
    fromSafePromise(setTimeout(ms, undefined, { signal, ref: false }).catch(ignore)),
};
