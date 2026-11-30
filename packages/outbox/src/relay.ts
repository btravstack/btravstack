import { randomUUID } from "node:crypto";

import { Config, Env, type ConfigInvalid, type EnvReading } from "@btravstack/config";
import {
  HealthCheckFailed,
  HealthChecks,
  RuntimePort,
  releasedBy,
  type Runtime,
  type RuntimeHost,
  Observers,
  noObserverMember,
  observe,
  observed,
  Clock,
  type ClockService,
  type Operation,
  type Settle,
} from "@btravstack/core";
import { Module, Port, Provider, type Scope, type ServiceOf } from "@btravstack/di";
import { ErrAsync, OkAsync, fromSafePromise, type AsyncResult } from "unthrown";

import {
  OutboxPublisher,
  OutboxStore,
  type OutboxMessage,
  type OutboxPublisherService,
  type OutboxStoreService,
} from "./outbox.js";
import { OutboxTenants, type OutboxTenantsService } from "./tenants.js";

/** How many messages one claim hands the publisher. */
const BATCH = 32;

/** The ceiling the back-off doubles towards, unless the poll interval is already longer. */
const MAX_BACKOFF_MS = 30_000;

/** How many published rows one prune deletes, so no sweep holds a long lock. */
const PRUNE_BATCH = 1_000;

const PRUNE_EVERY_MS = 60_000;

// While a batch comes back full: often enough to outpace a busy tenant's
// publishes, which a minute's single batch would not, and still paced.
const PRUNE_BACKLOG_MS = 1_000;

/** What {@link outbox} is handed. Each field pins the variable named beside it. */
export type OutboxOptions = {
  /** The idle sleep between sweeps — `OUTBOX_POLL_MS` (default `200`). */
  readonly pollMs?: number;
  /** The oldest pending age `/healthz` tolerates — `OUTBOX_MAX_LAG_MS` (default `60_000`). */
  readonly maxLagMs?: number;
  /**
   * How long a published row is kept before the relay deletes it —
   * `OUTBOX_RETAIN_MS` (default `0`: kept). `false` pins it off whatever the
   * deployment sets.
   */
  readonly retainMs?: number | false;
  /** How many tenants hold a claim at once — `OUTBOX_CONCURRENCY` (default `4`). */
  readonly concurrency?: number;
  /**
   * How long the relay serves the tenants it was last told before it asks
   * `OutboxTenants` again — `OUTBOX_TENANTS_REFRESH_MS` (default `10_000`, at
   * least `1_000`).
   */
  readonly tenantsRefreshMs?: number;
};

class OutboxConfig extends Port("OutboxConfig")<{
  readonly pollMs: number;
  readonly maxLagMs: number;
  readonly retainMs: number;
  readonly concurrency: number;
  readonly tenantsRefreshMs: number;
}> {}

/** What the relay serves now, which the health check reads. */
class OutboxServing extends Port("OutboxServing")<{
  /** Every tenant with a loop, the ones the source no longer lists included. */
  readonly tenants: Set<string>;
  /** Whether the source's last answer was a failure. */
  unlisted: boolean;
}> {}

/** The running relay. Nothing resolves it; it exists to be started and stopped. */
class OutboxRelay extends Port("OutboxRelay")<{
  readonly stop: () => AsyncResult<void, never>;
}> {}

type Observer = (operation: Operation) => Settle;

/** A tenant comes from a source, so it is unbounded and a detail, like the subject; the kind rides the instruments. */
const publishing = (message: OutboxMessage): Operation => ({
  component: "outbox",
  name: "publish",
  attributes: { operation: "publish", kind: message.kind },
  details: {
    "btravstack.tenant_id": message.tenantId,
    "btravstack.outbox.id": message.id,
    "btravstack.outbox.subject": message.subjectId,
  },
});

/** Not traced, for the claim's reason: one span per tenant per minute says nothing. */
const pruning = (tenantId: string): Operation => ({
  component: "outbox",
  name: "prune",
  attributes: { operation: "prune" },
  details: { "btravstack.tenant_id": tenantId },
  traced: false,
});

/** Not traced: one span per tenant per poll would bury the publishes it contains. */
const claiming = (tenantId: string): Operation => ({
  component: "outbox",
  name: "claim",
  attributes: { operation: "claim" },
  details: { "btravstack.tenant_id": tenantId },
  traced: false,
});

/** Not traced, like the claim: one span per refresh says nothing. */
const listing: Operation = {
  component: "outbox",
  name: "tenants",
  attributes: { operation: "tenants" },
  traced: false,
};

type Swept = "idle" | "full" | "failed";

const startRelay = (
  {
    store,
    publisher,
    source,
    serving,
    observers,
    clock,
    config: { pollMs, retainMs, concurrency, tenantsRefreshMs },
  }: {
    readonly store: OutboxStoreService;
    readonly publisher: OutboxPublisherService;
    readonly source: OutboxTenantsService;
    readonly serving: ServiceOf<typeof OutboxServing>;
    readonly observers: readonly Observer[];
    readonly clock: ClockService;
    readonly config: ServiceOf<typeof OutboxConfig>;
  },
  run?: RuntimeHost<never>["run"],
) => {
  const stopping = new AbortController();
  const { signal } = stopping;

  // A freed slot passes straight to the longest waiter rather than back to the
  // pool, so a tenant whose batch came back full queues behind the others
  // instead of retaking it. A stop answers every waiter `false` at once.
  let free = concurrency;
  const waiting: ((granted: boolean) => void)[] = [];
  signal.addEventListener("abort", () => {
    for (const wake of waiting.splice(0)) wake(false);
  });
  const take = (): Promise<boolean> => {
    if (free === 0) return new Promise((wake) => waiting.push(wake));
    free -= 1;
    return Promise.resolve(true);
  };
  const give = (): void => {
    const next = waiting.shift();
    if (next) next(true);
    else free += 1;
  };

  // In order, and stopping at the first refusal: publishing the rest would let
  // a later fact about a subject overtake the one still pending.
  const publishInOrder = async (batch: readonly OutboxMessage[]): Promise<readonly number[]> => {
    const published: number[] = [];
    for (const message of batch) {
      const sent = await observed(observers, publishing(message), () => publisher.publish(message));
      if (!sent.isOk()) break;
      published.push(message.id);
    }
    return published;
  };

  const sweep = async (tenantId: string): Promise<Swept> => {
    let swept: Swept = "idle";
    const claim = () =>
      observed(observers, claiming(tenantId), () =>
        store.claim(tenantId, BATCH, (batch) =>
          fromSafePromise(
            publishInOrder(batch).then((published) => {
              swept =
                published.length < batch.length
                  ? "failed"
                  : batch.length === BATCH
                    ? "full"
                    : "idle";
              return published;
            }),
          ),
        ),
      );
    const claimed = await (run
      ? run({ id: randomUUID(), kind: "outbox", tenantId }, claim)
      : claim());
    return claimed.isOk() ? swept : "failed";
  };

  // One batch per round: a long history is deleted between sweeps rather than
  // ahead of them.
  const prune = async (tenantId: string): Promise<boolean> => {
    const pruned = await observed(observers, pruning(tenantId), () =>
      store.prune(tenantId, retainMs, PRUNE_BATCH),
    );
    return pruned.isOk() && pruned.value === PRUNE_BATCH;
  };

  const backoff = (failures: number): number =>
    Math.min(pollMs * 2 ** failures, Math.max(pollMs, MAX_BACKOFF_MS));

  // A deadline is an instant and a delay, never `instant.add(…)`: `add` throws
  // on a fractional or an infinite delay, and a prune that is off is due never.
  type Deadline = { readonly from: Temporal.Instant; readonly afterMs: number };
  const dueIn = (afterMs: number): Deadline => ({ from: clock.now(), afterMs });
  const remaining = ({ from, afterMs }: Deadline): number =>
    afterMs - clock.now().since(from).total("milliseconds");

  let listed: ReadonlySet<string> = new Set();

  // One loop per tenant keeps claims serial within a tenant; the slots bound
  // how many claims and prunes, and so pooled connections, are held at once.
  const serve = async (tenantId: string): Promise<void> => {
    let due = dueIn(0);
    let pruneDue = dueIn(retainMs > 0 ? 0 : Number.POSITIVE_INFINITY);
    let swept: Swept = "idle";
    let failures = 0;
    while (!signal.aborted) {
      const wait = Math.min(remaining(due), remaining(pruneDue));
      if (wait > 0) await clock.sleep(wait, signal);
      if (signal.aborted || !(await take())) break;
      let drained = false;
      // One slot covers the sweep and the prune: each holds the tenant's
      // lock on a pooled connection.
      try {
        // A slot handed over as the stop landed goes back unused.
        if (signal.aborted) break;
        // Two deadlines: waking to prune must not retry a publish its backoff
        // still holds back.
        if (remaining(due) <= 0) {
          // Read before the sweep: a fact committed with the delisting must
          // be visible to the claim that retires the tenant.
          const delisted = !listed.has(tenantId);
          swept = await sweep(tenantId);
          failures = swept === "failed" ? failures + 1 : 0;
          due = dueIn(swept === "full" ? 0 : backoff(failures));
          drained = delisted && swept === "idle";
        }
        // Not after a full batch, so a backlog publishes first; after a failed
        // one too, since a refused head message must not hold retention back.
        if (!signal.aborted && swept !== "full" && remaining(pruneDue) <= 0) {
          const backlog = await prune(tenantId);
          pruneDue = dueIn(backlog ? PRUNE_BACKLOG_MS : PRUNE_EVERY_MS);
        }
      } finally {
        give();
      }
      // Checked and deleted in one step, so a tenant listed again meanwhile
      // either keeps this loop or is given a new one, never two.
      if (drained && !listed.has(tenantId)) {
        serving.tenants.delete(tenantId);
        return;
      }
    }
  };

  // Every loop in flight, and the first to fail: stop waits for the former
  // even after the latter has notified shutdown.
  const active = new Set<Promise<void>>();
  const failed = Promise.withResolvers<never>();
  const ended = Promise.withResolvers<void>();
  const running = Promise.race([failed.promise, ended.promise]);
  const track = (work: Promise<void>): void => {
    active.add(work);
    void work.catch(failed.reject).finally(() => active.delete(work));
  };

  // The whole set each time, so a tenant already served is never started
  // twice; a failed answer changes nothing but the health check's report.
  const refresh = async (): Promise<void> => {
    let failures = 0;
    while (!signal.aborted) {
      const answered = await observed(observers, listing, () => source.list());
      if (answered.isOk()) {
        listed = new Set(answered.value);
        for (const tenantId of listed) {
          if (serving.tenants.has(tenantId)) continue;
          serving.tenants.add(tenantId);
          track(serve(tenantId));
        }
      }
      serving.unlisted = !answered.isOk();
      failures = answered.isOk() ? 0 : failures + 1;
      await clock.sleep(
        answered.isOk() ? tenantsRefreshMs : Math.min(backoff(failures), tenantsRefreshMs),
        signal,
      );
    }
  };
  track(refresh());

  return {
    finished: fromSafePromise(running),
    stop: () =>
      fromSafePromise(
        (async () => {
          stopping.abort();
          // A failure can notify while another tenant still holds a claim.
          while (active.size > 0) await Promise.allSettled(active);
          ended.resolve();
          await running;
        })(),
      ),
  };
};

const relayModule = <const Standalone extends boolean>(
  standalone: Standalone,
  options: OutboxOptions,
): Module<
  HealthChecks | (Standalone extends true ? OutboxRuntime : never),
  ConfigInvalid,
  | EnvReading<
      never,
      | "OUTBOX_POLL_MS"
      | "OUTBOX_MAX_LAG_MS"
      | "OUTBOX_RETAIN_MS"
      | "OUTBOX_CONCURRENCY"
      | "OUTBOX_TENANTS_REFRESH_MS"
    >
  | OutboxStore
  | OutboxPublisher
  | OutboxTenants
  | Clock
  | Scope
> => {
  const config = Config.provider(OutboxConfig)(
    Config.object({
      pollMs: Config.pinned(
        options.pollMs,
        Config.integer("OUTBOX_POLL_MS", { min: 1, max: 60_000, default: 200 }),
      ),
      maxLagMs: Config.pinned(
        options.maxLagMs,
        Config.integer("OUTBOX_MAX_LAG_MS", { min: 1, default: 60_000 }),
      ),
      retainMs: Config.pinned(
        options.retainMs === false ? 0 : options.retainMs,
        Config.integer("OUTBOX_RETAIN_MS", { min: 0, default: 0 }),
      ),
      concurrency: Config.pinned(
        options.concurrency,
        Config.integer("OUTBOX_CONCURRENCY", { min: 1, default: 4 }),
      ),
      tenantsRefreshMs: Config.pinned(
        options.tenantsRefreshMs,
        Config.integer("OUTBOX_TENANTS_REFRESH_MS", { min: 1_000, default: 10_000 }),
      ),
    }),
  );

  const serving = Provider(OutboxServing)({
    inject: {},
    sync: () => ({ tenants: new Set<string>(), unlisted: false }),
  });

  const parts = {
    store: OutboxStore,
    publisher: OutboxPublisher,
    source: OutboxTenants,
    serving: OutboxServing,
    observers: Observers,
    config: OutboxConfig,
    clock: Clock,
  };

  const finalizers = new WeakMap<Runtime, () => Promise<void>>();
  const runtime = Provider(OutboxRuntime)({
    inject: parts,
    acquire: (bound) => {
      let started:
        | {
            readonly relay: ReturnType<typeof startRelay>;
            readonly keepAlive: ReturnType<typeof setInterval>;
          }
        | undefined;
      const stop = () => started?.relay.stop() ?? OkAsync();
      const service: Runtime = {
        name: "outbox",
        resolves: [],
        start: (host) => {
          const active = startRelay(bound, host.run);
          started = { relay: active, keepAlive: setInterval(Boolean, 2 ** 30) };
          return OkAsync({
            drain: (signal) => releasedBy(signal, stop()),
            stop,
            // A loop completes normally only after stop; defects still pass through.
            stopped: () =>
              active.finished.flatMap(() => fromSafePromise(new Promise<void>(() => {}))),
          });
        },
      };
      finalizers.set(service, () =>
        stop()
          .get()
          .finally(() => clearInterval(started?.keepAlive)),
      );
      return OkAsync(service);
    },
    release: (service) => finalizers.get(service)!(),
  });

  const relay = Provider(OutboxRelay)({
    inject: parts,
    acquire: (bound) => OkAsync(startRelay(bound)),
    release: (running) => running.stop().get(),
  });

  const healthCheck = Provider.member(HealthChecks)({
    inject: {
      store: OutboxStore,
      serving: OutboxServing,
      config: OutboxConfig,
      observers: Observers,
      clock: Clock,
    },
    sync: ({ store, serving: served, observers, clock, config: { maxLagMs } }) => ({
      name: "outbox",
      check: () =>
        store.oldestPending([...served.tenants]).flatMap((oldest) => {
          const behind = oldest
            .map(({ tenantId, occurredAt }) => ({
              tenantId,
              lagMs: clock.now().since(occurredAt).total("milliseconds"),
            }))
            .filter(({ lagMs }) => lagMs > maxLagMs);
          // Which tenant is behind is the observers' to know: `/healthz` is
          // served off the loopback interface and names no tenant.
          for (const { tenantId, lagMs } of behind) {
            observe(observers, {
              component: "outbox",
              name: "health",
              attributes: { operation: "health" },
              details: { "btravstack.tenant_id": tenantId, "btravstack.outbox.lag_ms": lagMs },
              traced: false,
            })({ outcome: "error" });
          }
          if (behind.length > 0)
            return ErrAsync(
              new HealthCheckFailed({
                reason: "the oldest pending message is older than the allowed lag",
              }),
            );
          // What the source refused with went to the observers when it answered.
          return served.unlisted
            ? ErrAsync(new HealthCheckFailed({ reason: "the tenant source did not answer" }))
            : OkAsync();
        }),
    }),
  });

  // Cast for the exports alone: which provider is composed is a run-time
  // branch, so the annotation states what each mode exports.
  return Module("Outbox")({
    needs: [Env, OutboxStore, OutboxPublisher, OutboxTenants, Clock],
    provides: [
      config,
      serving,
      noObserverMember,
      ...(standalone ? [runtime] : [relay]),
      healthCheck,
    ],
    exports: [HealthChecks, ...(standalone ? [OutboxRuntime] : [])],
  }) as never;
};

/** The standalone relay's runtime port, sharing the kernel's one runtime id. */
export class OutboxRuntime extends RuntimePort<Runtime> {}

/**
 * The outbox relay: the other half of a write that recorded its fact in the
 * same transaction as the row it describes. It claims each tenant's oldest
 * pending messages, hands them to the application's {@link OutboxPublisher}
 * in outbox order, marks published what was published, and sleeps.
 *
 * ```ts
 * Module("Relay")({
 *   imports: [outbox()],
 *   provides: [store, publisher, configuredOutboxTenants({ tenants: ["acme"] })],
 *   exports: [HealthChecks],
 * });
 * ```
 *
 * **Its tenants are the `OutboxTenants` port's answer**, asked at the start
 * and every `tenantsRefreshMs` after. A tenant that appears is served from the
 * next answer on; one that has gone is served until a sweep finds nothing
 * pending for it. A source that fails is reported and asked again, while the
 * tenants already known keep being served.
 *
 * **At-least-once, with replicas taking turns.** A crash between a publish and
 * its mark re-publishes on the next claim, and so does a claiming session the
 * database ends mid-batch, so a subscriber must tolerate a repeat, keyed by the
 * outbox id. What the claim rules out is replicas racing: a tenant is held by
 * one relay while its claiming session lives and skipped by the rest, so its
 * committed facts go out in outbox order — which is not commit order: an id
 * still in an open transaction surfaces after a higher one that committed.
 *
 * **A refused publish stops the tenant's batch** and backs that tenant off,
 * doubling from the poll interval to 30 seconds, so a later fact never
 * overtakes an earlier one. A message the publisher refuses forever therefore
 * holds its tenant's outbox — which is what the health check is for: it
 * reports a tenant whose oldest pending message is older than `maxLagMs`.
 *
 * **At most `concurrency` tenants hold a claim or a prune at once**, each on
 * one pooled connection for its whole batch; the rest wait their turn in
 * order. The
 * default of 4 leaves most of a 10-connection pool to the publisher and the
 * requests sharing it. A publish that never settles holds its slot, so a
 * publisher that can hang answers `Err` on a timeout of its own.
 *
 * Started as the graph builds, before the runtime accepts anything, and
 * stopped when the application scope closes, after the runtime has drained.
 * Every claim and publish is reported to `Observers`; the module holds no
 * logger of its own.
 */
export const outbox = (options: OutboxOptions = {}) => relayModule(false, options);

/**
 * Run the relay as the process's only runtime. Export `OutboxRuntime` and
 * `HealthChecks` from the application root and pass it to `runMain`.
 * Polling starts at runtime startup, stops at drain, and the current claims
 * are awaited up to the drain deadline. Scope teardown still waits for claims
 * before releasing the store and publisher, bounded by `stopTimeoutMs`.
 */
export const outboxRuntime = (options: OutboxOptions = {}) => relayModule(true, options);
