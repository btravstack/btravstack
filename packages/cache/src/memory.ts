import { Clock, systemClock, type ClockService } from "@btravstack/core";
import { Module, Provider } from "@btravstack/di";
import { OkAsync } from "unthrown";

import { CacheBackend, type CacheBackendService, type CacheHit } from "./cache.js";

export type MemoryCacheOptions = {
  /**
   * What `ttlMs` is measured against. Defaults to the kernel's `systemClock`;
   * a spec passes `createFakeClock()` so an expiry is asserted without a real
   * wait.
   */
  readonly clock?: ClockService;
};

type Entry = {
  readonly value: unknown;
  readonly storedAt: Temporal.Instant;
  readonly ttlMs: number | undefined;
};

/**
 * The in-memory adapter's service, so a spec can drive it without a graph.
 *
 * Expiry is lazy, checked on read rather than swept on a timer: a timer would
 * keep the event loop alive, which a kernel built around a process that can end
 * has no business doing. Nothing is serialised — the value comes back as the
 * same reference, which is the honest difference from the Redis adapter rather
 * than a deep-cloning fake that would hide a mutation bug.
 *
 * ponytail: no eviction and no maximum size, so a process caching unbounded keys
 * grows unbounded. The upgrade path is the Redis adapter.
 */
export const memoryCacheBackend = (options: MemoryCacheOptions = {}): CacheBackendService => {
  const clock = options.clock ?? systemClock;
  const entries = new Map<string, Entry>();

  return {
    get: (key) => {
      const entry = entries.get(key);
      if (entry === undefined) return OkAsync(undefined);
      if (
        entry.ttlMs !== undefined &&
        clock.now().since(entry.storedAt).total("milliseconds") >= entry.ttlMs
      ) {
        entries.delete(key);
        return OkAsync(undefined);
      }
      return OkAsync<CacheHit | undefined>({ value: entry.value });
    },
    set: (key, value, setOptions) => {
      entries.set(key, { value, storedAt: clock.now(), ttlMs: setOptions?.ttlMs });
      return OkAsync();
    },
    delete: (key) => {
      entries.delete(key);
      return OkAsync();
    },
  };
};

/**
 * The adapter as a provider, which is the shape `@btravstack/testing`'s
 * `overridden` takes: a spec substitutes this for the Redis one under the
 * application's real root, and every sibling provider still constructs. It
 * measures `ttlMs` against the injected `Clock`, the one `start` seeds.
 */
export const memoryCacheProvider = () =>
  Provider(CacheBackend)({
    inject: { clock: Clock },
    sync: ({ clock }) => memoryCacheBackend({ clock }),
  });

/** The adapter as a module, which is the shape `cache({ adapter })` takes. */
export const memoryCache = (): Module<CacheBackend, never, Clock> =>
  Module("MemoryCache")({
    provides: [memoryCacheProvider()],
    exports: [CacheBackend],
  });
