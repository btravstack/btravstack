import {
  HealthCheckFailed,
  HealthChecks,
  Observers,
  noObserverMember,
  observe,
} from "@btravstack/core";
import { Module, Provider } from "@btravstack/di";
import { Err, Ok, P } from "unthrown";

import { instrument } from "./instrument.js";
import { Storage, StorageBackend } from "./storage.js";

export type StorageOptions<E, N> = {
  /**
   * The adapter module: `memoryStorage()` from this entry point, `s3Storage()`
   * from `@btravstack/storage/s3`, or one an application wrote itself over
   * `StorageBackend`.
   */
  readonly adapter: Module<StorageBackend, E, N>;
};

/**
 * The storage starter: an adapter, and `Storage` provided from it.
 *
 * ```ts
 * storage({ adapter: s3Storage() });
 * ```
 *
 * **Two ports, because di allows one provider per port per graph**: the port an
 * application depends on must not be the one an adapter provides, which is what
 * lets this function be the seam.
 *
 * **There is no `instrumented` flag.** Every operation is handed to whatever
 * contributed to `Observers`; a graph that composed no observability has only
 * this module's own no-op member, so it costs one call per operation and nothing
 * else.
 */
export const storage = <E, N>({
  adapter,
}: StorageOptions<E, N>): Module<Storage | HealthChecks, E, N> => {
  const healthCheck = Provider.member(HealthChecks)({
    inject: { backend: StorageBackend, observers: Observers },
    sync: ({ backend, observers }) => ({
      name: "storage",
      // The probe key is never written, so `ObjectNotFound` is the
      // store ANSWERING and therefore healthy; only the adapter
      // reporting it could not reach the store at all is unhealthy.
      check: () =>
        backend
          .get("btravstack:health")
          .map((): void => undefined)
          .flatMapErrCases((matcher) =>
            matcher
              .with(P.tag("ObjectNotFound"), () => Ok<void>(undefined))
              // The adapter's reason is its client's words, and `/healthz` is
              // served off the loopback interface: the observers get them.
              .with(P.tag("StorageUnavailable"), (cause) => {
                observe(observers, {
                  component: "storage",
                  name: "health",
                  attributes: {},
                  traced: false,
                })({ outcome: "error", cause });
                return Err(new HealthCheckFailed({ reason: "the store did not answer" }));
              }),
          ),
    }),
  });

  return Module("Storage")({
    imports: [adapter],
    provides: [
      noObserverMember,
      Provider(Storage)({
        inject: { backend: StorageBackend, observers: Observers },
        sync: ({ backend, observers }) => instrument(backend, observers),
      }),
      healthCheck,
    ],
    exports: [Storage, HealthChecks],
  });
};
