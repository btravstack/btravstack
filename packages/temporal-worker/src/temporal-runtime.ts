import { Config, Env, type ConfigInvalid, type EnvReading } from "@btravstack/config";
import {
  Observers,
  RuntimePort,
  observed,
  RuntimeStartFailed,
  noObserverMember,
  releasedBy,
  type Operation,
  type Runtime,
  type RuntimeHost,
  type Serving,
  type Settle,
  type AnyUnitModule,
  type UnitNeedsOf as UnitNeedsOfModule,
} from "@btravstack/core";
import {
  Module,
  Port,
  Provider,
  type PortClassOf,
  type PortInstance,
  type Scope,
  type ServiceOf,
} from "@btravstack/di";
import type { ContractDefinition } from "@temporal-contract/contract";
import {
  declareActivitiesHandler,
  type DeclareActivitiesHandlerOptions,
  type EmptyContext,
} from "@temporal-contract/worker/activity";
import { msToNumber, type DataConverter, type Duration } from "@temporalio/common";
import { NativeConnection, Worker, type WorkflowBundleWithSourceMap } from "@temporalio/worker";
import {
  Ok,
  OkAsync,
  TaggedError,
  fromPromise,
  fromSafePromise,
  fromSafeThrowable,
  fromThrowable,
  type AsyncResult,
} from "unthrown";

import { activityUnits } from "./activity-units.js";
import {
  connectionOptions,
  credentialsOf,
  reloading,
  rotates,
  temporalSecurity,
  type Credentials,
  type TemporalConnectionSecurity,
  type TemporalApiKeySource,
  type TemporalApiKeyUnavailable,
} from "./connection-security.js";
import { taskQueueField } from "./task-queue.js";
import { forkOf, unitsOf } from "./unit.js";
import { capacityFields, capacityOptions, validateCapacity } from "./worker-capacity.js";
import type { ActivityInputInstance } from "./workflow-activities.js";

/** What the worker publishes once it is polling, read back through `RunningApp.runtimeInfo()`. */
export type TemporalInfo = {
  readonly taskQueue: string;
  readonly namespace: string;
};

/**
 * Where the workflow sandbox's code comes from. Two arms because the two
 * callers genuinely differ: a process points at the module and lets Temporal
 * bundle it, while a spec hands over a bundle it built and memoised once —
 * bundling per test is the most expensive thing a suite does.
 */
export type WorkflowSource =
  | { readonly workflowsPath: string }
  | { readonly workflowBundle: WorkflowBundleWithSourceMap };

/**
 * Where the Temporal service is, as a service: the starter binds it from the
 * environment — `TEMPORAL_ADDRESS` (default `127.0.0.1:7233`),
 * `TEMPORAL_NAMESPACE` (default `default`) and the shutdown budgets below —
 * unless pinned, and anything else in the graph may read it. The connection's
 * security is read from `TEMPORAL_TLS`, `TEMPORAL_TLS_*`, `TEMPORAL_API_KEY`,
 * `TEMPORAL_API_KEY_PATH` and `TEMPORAL_CREDENTIALS_RELOAD_MS`, and is never
 * pinned. `@btravstack/temporal-client`'s `temporalClient` reads the same
 * variables, so a client in the worker's process connects alike.
 */
export class TemporalConfig extends Port("TemporalConfig")<
  {
    readonly address: string;
    readonly namespace: string;
    readonly taskQueue: string;
    /** Temporal's `shutdownGraceTime`, in milliseconds. */
    readonly gracePeriodMs: number;
    /** Temporal's `shutdownForceTime`, in milliseconds. */
    readonly forceAfterMs: number;
    readonly maxCachedWorkflows?: number | undefined;
    readonly maxConcurrentWorkflowTaskExecutions?: number | undefined;
    readonly maxConcurrentActivityTaskExecutions?: number | undefined;
  } & TemporalConnectionSecurity
> {}

/**
 * The connection, as a resource of the graph: di opens it with the scope and
 * closes it on every exit path, startup failure included.
 */
export class TemporalConnection extends Port("TemporalConnection")<NativeConnection> {}

/**
 * The service at `TemporalConfig.address` did not answer — or refused the
 * connection's TLS or credentials. Modeled rather than
 * left a defect because an operator *can* act on it — the address is wrong or
 * the service is down, and neither is a bug in this code — so `runMain` exits
 * `1`, a startup `Err`, not the `70` a defect earns.
 */
export class TemporalUnreachable extends TaggedError("TemporalUnreachable")<{
  readonly address: string;
  readonly cause: unknown;
}> {
  override message = `the Temporal service at ${this.address} did not answer`;
}

/** The runtime's port: what the starter provides, and what `TemporalModule` exports for `start` to boot. */
export class TemporalRuntime extends RuntimePort<Runtime<never, TemporalInfo>> {}

/** The needs a bound `unit.activity` module still owes, less the input the fork's seed discharges. */
export type UnitNeedsOf<Unit> = UnitNeedsOfModule<Unit, ActivityInputInstance>;

/**
 * The activity implementations `declareActivitiesHandler` takes for `C`.
 * `TContext` is what an implementation reads off `helpers.context` — left
 * empty for the port the composed record lands on, and the declared
 * `{ unit }` record for the piece that declared it.
 */
export type ActivitiesOf<
  C extends ContractDefinition,
  TContext extends Record<string, unknown> | EmptyContext = EmptyContext,
> = DeclareActivitiesHandlerOptions<C, TContext>["activities"];

/**
 * The activities' port — one id, the starter's own, which an application never
 * names. Generic at the value level (one `Port(...)` call, so no duplicate-id
 * warning however many contracts instantiate it) and fixed per contract at the
 * type level through `ActivitiesPortOf<C>`, so a provider built for one contract
 * cannot be handed to a module declaring another. Exported for this package's
 * tests, not from `index.ts`.
 */
export const TemporalActivitiesPort = Port("TemporalActivities");

/** The activities port class, typed for `C`: what `TemporalActivities(contract)(…).port` is. */
export type ActivitiesPortOf<C extends ContractDefinition> = PortClassOf<
  "TemporalActivities",
  ActivitiesOf<C>
>;

/** The activities port's instance for `C` — the module's one need. */
export type ActivitiesInstanceOf<C extends ContractDefinition> = PortInstance<
  "TemporalActivities",
  ActivitiesOf<C>
>;

/** An application-declared port carrying the Temporal `DataConverter` a worker and its clients share. */
export type DataConverterPort = PortClassOf<string, DataConverter>;

/**
 * What a Temporal deployment tunes, shared verbatim by the starter and
 * `TemporalModule` — spelled once so the two cannot drift, which is what a
 * second copy of an option list always eventually does.
 */
export type TemporalTuning<
  Unit extends AnyUnitModule | undefined = undefined,
  Converter extends DataConverterPort = never,
  ApiKey extends PortClassOf<string, TemporalApiKeySource> = never,
> = {
  /** Pins `TemporalConfig.address` instead of reading `TEMPORAL_ADDRESS`. */
  readonly address?: string;
  /** Pins `TemporalConfig.namespace` instead of reading `TEMPORAL_NAMESPACE`. */
  readonly namespace?: string;
  /** Physical polling queue, independent of the logical contract and DI identities. Pins TEMPORAL_TASK_QUEUE. */
  readonly taskQueue?: string;
  /**
   * Pins `TemporalConfig.forceAfterMs` instead of reading
   * `TEMPORAL_FORCE_AFTER_MS` (default `15_000`) — Temporal's
   * `shutdownForceTime`. Keep it at or below the kernel's `drainTimeoutMs`,
   * which is why it reads the environment: the two are set together, in the
   * same manifest.
   */
  readonly forceAfter?: Duration;
  /**
   * Pins `TemporalConfig.gracePeriodMs` instead of reading
   * `TEMPORAL_GRACE_PERIOD_MS` (default `10_000`) — Temporal's
   * `shutdownGraceTime`.
   */
  readonly gracePeriod?: Duration;
  /** Pins TEMPORAL_MAX_CACHED_WORKFLOWS. Zero disables caching; otherwise at least two. */
  readonly maxCachedWorkflows?: number;
  /** Pins TEMPORAL_MAX_CONCURRENT_WORKFLOW_TASK_EXECUTIONS. Fixed workflow-task slots. */
  readonly maxConcurrentWorkflowTaskExecutions?: number;
  /** Pins TEMPORAL_MAX_CONCURRENT_ACTIVITY_TASK_EXECUTIONS. Fixed non-local activity slots. */
  readonly maxConcurrentActivityTaskExecutions?: number;
  /** Custom tuners are not supported by this starter's named fixed-capacity options. */
  readonly tuner?: never;
  /**
   * The unit module the worker forks around every activity attempt it
   * dispatches, seeded with the validated input on `ActivityInput(contract)`.
   * Built after the activity is invoked, before it runs; torn down when the
   * unit closes. What it exports is what a piece may declare on its own
   * `unit:` record.
   */
  readonly unit?: { readonly activity?: Unit };
  /**
   * The application's port for the `DataConverter` handed to `Worker.create`
   * — a payload codec encrypting each payload, for instance. Every client of
   * the worker's workflows must resolve the same one, or each side reads the
   * other's payloads as ciphertext. The port joins this module's needs.
   */
  readonly dataConverter?: Converter;
  /** The application's renewable bearer source. Requires TLS and excludes static credentials and mTLS. */
  readonly apiKey?: ApiKey;
};

/**
 * The workflow source a worker needs: required when the contract declares a
 * workflow, which the worker would otherwise boot and never run, and optional
 * only for a contract that declares none (an activity-only worker).
 */
export type WorkflowsOption<C extends ContractDefinition> = [keyof C["workflows"]] extends [never]
  ? { readonly workflows?: WorkflowSource }
  : { readonly workflows: WorkflowSource };

export type TemporalOptions<
  C extends ContractDefinition,
  Unit extends AnyUnitModule | undefined = undefined,
  Converter extends DataConverterPort = never,
  ApiKey extends PortClassOf<string, TemporalApiKeySource> = never,
> = TemporalTuning<Unit, Converter, ApiKey> & {
  /**
   * The contract; the task queue this worker polls is read off it, and the
   * activities port is typed by it. The starter calls
   * `declareActivitiesHandler` itself, with its unit middleware in place.
   */
  readonly contract: C;
} & WorkflowsOption<C>;

const DEFAULT_GRACE_MS = 10_000;
const DEFAULT_FORCE_MS = 15_000;

/**
 * A `Duration` as the milliseconds a config field holds. Temporal's own
 * `msToNumber` is what parses its string form, and it is exported for exactly
 * this — a pin of `"10 seconds"` and a `TEMPORAL_GRACE_PERIOD_MS` of `10000`
 * have to reach the worker as the same number.
 */
const durationMs = (duration: Duration | undefined): number | undefined =>
  duration === undefined ? undefined : msToNumber(duration);

type Provided = TemporalRuntime | TemporalConfig | TemporalConnection;

const workerRuns = new WeakMap<NativeConnection, AsyncResult<void, never>>();

/** The credentials a connection whose files can rotate was opened with; an overridden connection has none. */
const connectionCredentials = new WeakMap<NativeConnection, Credentials>();

const connect = (
  address: string,
  credentials: Credentials,
): AsyncResult<NativeConnection, TemporalUnreachable> =>
  fromPromise(
    NativeConnection.connect({ address, ...connectionOptions(credentials) }),
    (cause) => new TemporalUnreachable({ address, cause }),
  );

/**
 * The Temporal starter: a module providing the runtime, its configuration
 * (bound from the `TEMPORAL_*` variables unless pinned) and the connection (a
 * resource opened with the scope and closed with it; a service that will not
 * answer is a modeled `TemporalUnreachable`). Import it next to the
 * application, export `TemporalRuntime`, provide the activities — the
 * activities port is a need of this module.
 *
 * Each configuration field is pinned on its own: a pinned field reads nothing
 * from the environment, and a field left unpinned still does.
 */
export const temporal = <
  C extends ContractDefinition,
  Unit extends AnyUnitModule | undefined = undefined,
  Converter extends DataConverterPort = never,
  ApiKey extends PortClassOf<string, TemporalApiKeySource> = never,
>(
  options: TemporalOptions<C, Unit, Converter, ApiKey>,
): Module<
  Provided,
  | ConfigInvalid
  | TemporalUnreachable
  | ([ApiKey] extends [never] ? never : TemporalApiKeyUnavailable),
  | EnvReading<
      never,
      | "TEMPORAL_ADDRESS"
      | "TEMPORAL_NAMESPACE"
      | "TEMPORAL_TASK_QUEUE"
      | "TEMPORAL_MAX_CACHED_WORKFLOWS"
      | "TEMPORAL_MAX_CONCURRENT_WORKFLOW_TASK_EXECUTIONS"
      | "TEMPORAL_MAX_CONCURRENT_ACTIVITY_TASK_EXECUTIONS"
      | "TEMPORAL_GRACE_PERIOD_MS"
      | "TEMPORAL_FORCE_AFTER_MS"
      | "TEMPORAL_TLS"
      | "TEMPORAL_TLS_SERVER_CA_CERT_PATH"
      | "TEMPORAL_TLS_SERVER_NAME"
      | "TEMPORAL_TLS_CLIENT_CERT_PATH"
      | "TEMPORAL_TLS_CLIENT_KEY_PATH"
      | "TEMPORAL_API_KEY"
      | "TEMPORAL_API_KEY_PATH"
      | "TEMPORAL_CREDENTIALS_RELOAD_MS"
    >
  | Scope
  | ActivitiesInstanceOf<C>
  | UnitNeedsOf<Unit>
  | InstanceType<Converter>
  | InstanceType<ApiKey>
> => {
  const { address, namespace } = options;
  const activities = TemporalActivitiesPort as ActivitiesPortOf<C>;
  const schema = Config.object({
    address: Config.pinned(
      address,
      Config.string("TEMPORAL_ADDRESS", { default: "127.0.0.1:7233" }),
    ),
    namespace: Config.pinned(
      namespace,
      Config.string("TEMPORAL_NAMESPACE", { default: "default" }),
    ),
    taskQueue: Config.pinned(options.taskQueue, taskQueueField(options.contract)),
    gracePeriodMs: Config.pinned(
      durationMs(options.gracePeriod),
      Config.integer("TEMPORAL_GRACE_PERIOD_MS", { default: DEFAULT_GRACE_MS, min: 0 }),
    ),
    forceAfterMs: Config.pinned(
      durationMs(options.forceAfter),
      Config.integer("TEMPORAL_FORCE_AFTER_MS", { default: DEFAULT_FORCE_MS, min: 0 }),
    ),
    ...capacityFields(options),
    ...temporalSecurity,
  });
  const config = Provider(TemporalConfig)({
    inject: { env: Config.env(schema) },
    make: ({ env }) =>
      Config.parse(
        TemporalConfig.portId,
        schema,
      )(env).flatMap((bound) => validateCapacity(bound, options.tuner).map(() => bound)),
  });
  return Module("Temporal")({
    needs: [Env, activities],
    provides: [
      config,
      Provider(TemporalConnection)({
        inject: {
          config: TemporalConfig,
          ...((options.apiKey === undefined ? {} : { apiKey: options.apiKey }) as {
            apiKey: ApiKey;
          }),
        },
        acquire: ({
          config: bound,
          apiKey: source,
        }: {
          readonly config: ServiceOf<TemporalConfig>;
          readonly apiKey?: TemporalApiKeySource;
        }) =>
          credentialsOf(TemporalConfig.portId, bound, source).flatMap((credentials) =>
            connect(bound.address, credentials).tap((connection) => {
              if (rotates(bound, source)) connectionCredentials.set(connection, credentials);
            }),
          ),
        release: (connection) =>
          connection.close().catch((cause: unknown) => {
            const running = workerRuns.get(connection);
            if (!heldByWorker(cause) || running === undefined) return Promise.reject(cause);
            // Await the Result itself: a failed run must still release its connection.
            return Promise.resolve(running).then(() => connection.close());
          }),
      }),
      noObserverMember,
      Provider(TemporalRuntime)({
        inject: {
          connection: TemporalConnection,
          config: TemporalConfig,
          activities,
          observers: Observers,
          ...(options.dataConverter === undefined ? {} : { dataConverter: options.dataConverter }),
          ...((options.apiKey === undefined ? {} : { apiKey: options.apiKey }) as {
            apiKey: ApiKey;
          }),
        },
        sync: ({
          connection,
          config: bound,
          activities: impls,
          observers,
          dataConverter,
          apiKey,
        }: {
          readonly connection: NativeConnection;
          readonly config: ServiceOf<TemporalConfig>;
          readonly activities: ActivitiesOf<C>;
          readonly observers: readonly ((operation: Operation) => Settle)[];
          readonly dataConverter?: DataConverter;
          readonly apiKey?: TemporalApiKeySource;
        }): Runtime<never, TemporalInfo> => ({
          name: "temporal",
          resolves: [],
          units: unitsOf(options.unit?.activity, impls as Readonly<Record<string, unknown>>),
          start: (host) =>
            createWorker(host, connection, bound, impls, options, observers, dataConverter, apiKey),
        }),
      }),
    ],
    exports: [TemporalRuntime, TemporalConfig, TemporalConnection],
    // `as never`/`as unknown as Module<…>`, below: the Needs channel carries a
    // bound `unit.activity` module's own unmet needs, though nothing HERE
    // reads them — it is forked over the application context at dispatch, so
    // what it needs is exactly what the composition root must supply, and
    // this is what makes di's own `UNSATISFIED DEPENDENCIES` gate say so.
  } as never) as unknown as Module<
    Provided,
    | ConfigInvalid
    | TemporalUnreachable
    | ([ApiKey] extends [never] ? never : TemporalApiKeyUnavailable),
    | EnvReading<
        never,
        | "TEMPORAL_ADDRESS"
        | "TEMPORAL_NAMESPACE"
        | "TEMPORAL_TASK_QUEUE"
        | "TEMPORAL_MAX_CACHED_WORKFLOWS"
        | "TEMPORAL_MAX_CONCURRENT_WORKFLOW_TASK_EXECUTIONS"
        | "TEMPORAL_MAX_CONCURRENT_ACTIVITY_TASK_EXECUTIONS"
        | "TEMPORAL_GRACE_PERIOD_MS"
        | "TEMPORAL_FORCE_AFTER_MS"
        | "TEMPORAL_TLS"
        | "TEMPORAL_TLS_SERVER_CA_CERT_PATH"
        | "TEMPORAL_TLS_SERVER_NAME"
        | "TEMPORAL_TLS_CLIENT_CERT_PATH"
        | "TEMPORAL_TLS_CLIENT_KEY_PATH"
        | "TEMPORAL_API_KEY"
        | "TEMPORAL_API_KEY_PATH"
        | "TEMPORAL_CREDENTIALS_RELOAD_MS"
      >
    | Scope
    | ActivitiesInstanceOf<C>
    | UnitNeedsOf<Unit>
    | InstanceType<Converter>
    | InstanceType<ApiKey>
  >;
};

const startFailed = (cause: unknown): RuntimeStartFailed =>
  new RuntimeStartFailed({ runtime: "temporal", cause });

const heldByWorker = (cause: unknown): boolean =>
  cause instanceof Error && cause.name === "IllegalStateError";

const createWorker = <
  C extends ContractDefinition,
  Unit extends AnyUnitModule | undefined,
  Converter extends DataConverterPort,
  ApiKey extends PortClassOf<string, TemporalApiKeySource>,
>(
  host: RuntimeHost<never>,
  connection: NativeConnection,
  config: ServiceOf<TemporalConfig>,
  activities: ActivitiesOf<C>,
  options: TemporalOptions<C, Unit, Converter, ApiKey>,
  observers: readonly ((operation: Operation) => Settle)[],
  dataConverter: DataConverter | undefined,
  apiKey: TemporalApiKeySource | undefined,
): AsyncResult<Serving<TemporalInfo>, RuntimeStartFailed> => {
  const { namespace, taskQueue } = config;

  // INSIDE the qualifier: `declareActivitiesHandler` throws on a contract it
  // cannot satisfy, and outside it that throw is a defect — `runMain` exit 70
  // where a modeled startup failure earns 1.
  return fromThrowable(
    () =>
      declareActivitiesHandler({
        contract: options.contract,
        middleware: activityUnits(
          host,
          observers,
          (key) =>
            forkOf((activities as Readonly<Record<string, unknown>>)[key]) ??
            options.unit?.activity,
        ),
        activities,
      }),
    startFailed,
  )()
    .toAsync()
    .flatMap((handler) =>
      fromPromise(
        Worker.create({
          connection,
          namespace,
          taskQueue,
          ...options.workflows,
          activities: handler,
          shutdownGraceTime: config.gracePeriodMs,
          shutdownForceTime: config.forceAfterMs,
          ...capacityOptions(config),
          ...(dataConverter === undefined ? {} : { dataConverter }),
        }),
        startFailed,
      ),
    )
    .map((worker) => {
      const serving = poll(worker, taskQueue, namespace, connection);
      const credentials = connectionCredentials.get(connection);
      if (credentials === undefined) return serving;
      let unavailable!: () => void;
      const unavailablePromise = new Promise<void>((resolve) => {
        unavailable = resolve;
      });
      rotate(
        worker,
        connection,
        config,
        credentials,
        observers,
        workerRuns.get(connection)!,
        apiKey,
        unavailable,
      );
      return apiKey === undefined
        ? serving
        : {
            ...serving,
            stopped: () =>
              fromSafePromise(Promise.race([serving.stopped(), unavailablePromise])).map(
                () => undefined,
              ),
          };
    });
};

const RELOAD: Operation = { component: "temporal", name: "reload", attributes: {} };

/**
 * Re-reads the connection's files while the worker runs. Changed TLS files
 * open a new connection the worker moves to, `Worker.connection`'s own swap,
 * and the one it left is closed; a changed API key is set on the connection
 * in use. Each change is observed as `temporal` / `reload`, a refusal
 * or an unreadable file included. Once the run settles, the reloading stops and the last connection
 * the worker moved to is closed; the one the graph opened stays the graph's.
 */
const rotate = (
  worker: Worker,
  opened: NativeConnection,
  config: ServiceOf<TemporalConfig>,
  credentials: Credentials,
  observers: readonly ((operation: Operation) => Settle)[],
  running: AsyncResult<void, never>,
  source: TemporalApiKeySource | undefined,
  unavailable: () => void,
): void => {
  let current = opened;
  // Every connection the reloading opened and has not closed: the worker's, or one it refused.
  const owned = new Set<NativeConnection>();
  const stop = reloading(
    TemporalConfig.portId,
    config,
    credentials,
    (next, change) =>
      observed(observers, RELOAD, () =>
        change === "tls"
          ? connect(config.address, next).flatMap((fresh) => {
              owned.add(fresh);
              return fromSafeThrowable(() => {
                worker.connection = fresh;
              })()
                .toAsync()
                .flatMap(() => {
                  const previous = current;
                  current = fresh;
                  return owned.delete(previous) ? fromSafePromise(previous.close()) : OkAsync();
                });
            })
          : fromSafePromise(current.setApiKey(change.apiKey)),
      ),
    (failure) => {
      void observed(observers, RELOAD, () => failure.toAsync());
    },
    source,
    () =>
      fromSafeThrowable(() => {
        // This is the reload in flight: withdraw future ticks without awaiting itself.
        void stop();
        unavailable();
        if (worker.getState() === "RUNNING") worker.shutdown();
      })().toAsync(),
  );
  // However the run settles, what the reloading opened is closed, after a reload in flight.
  const settle = (): void => {
    void fromSafePromise(Promise.resolve(stop())).flatMap(() =>
      fromSafePromise(Promise.all([...owned].map((connection) => connection.close()))),
    );
  };
  running.tap(settle).tapFailure(settle);
};

/**
 * The `Serving` over a started worker.
 *
 * @internal Exported for `temporal-runtime.spec.ts` alone: the `stopped`
 * channel is about a worker's `run()` REJECTING mid-flight, and there is no way
 * to make a real one do that without taking the shared Temporal server down for
 * every other spec. A stub worker is what reaches that arm.
 */
export const poll = (
  worker: Worker,
  taskQueue: string,
  namespace: string,
  connection?: NativeConnection,
): Serving<TemporalInfo> & { readonly stopped: () => AsyncResult<void, never> } => {
  // `run()` moves the worker to RUNNING synchronously, before its first await,
  // which is what lets `stopPolling` trust `getState()`. The result is HELD,
  // not dropped: `run()` can defect, and an empty error channel is not an empty
  // defect channel.
  const running = fromSafePromise(worker.run());
  if (connection !== undefined) workerRuns.set(connection, running);

  // `shutdown()` on a worker that is not RUNNING throws Temporal's
  // `IllegalStateError`, and both methods below can reach it — on the signal
  // path `stop` always runs after `drain` already shut the worker down.
  const stopPolling = (): void => {
    if (worker.getState() === "RUNNING") worker.shutdown();
  };

  // `asked` once the KERNEL asked: `run()` settling after it did is the ordinary
  // shutdown; settling before is the worker having given up on its own. The
  // deadline is the kernel's, kept from `drain` so `stop` is released by the
  // same abort. Without it a `stop` that waits on `running` all over again puts
  // Temporal's `shutdownForceTime` back in charge of when the process exits.
  let shutdown:
    | { readonly tag: "polling" }
    | { readonly tag: "asked"; readonly deadline: AbortSignal | undefined } = { tag: "polling" };

  const ask = (deadline: AbortSignal | undefined): AsyncResult<void, never> => {
    shutdown = { tag: "asked", deadline };
    stopPolling();
    return deadline === undefined ? running : releasedBy(deadline, running);
  };

  // Never settles, which is how a channel says "not this route": the kernel
  // races this against its own shutdown deferred, so resolving it on the
  // ordinary path would report `runtimeStopped` for every clean exit.
  const withdrawn = (): AsyncResult<void, never> => fromSafePromise(new Promise<void>(() => {}));

  return {
    info: { taskQueue, namespace },
    // `run()` rejecting mid-flight — the worker reaching `FAILED` — is the
    // whole reason this channel exists: the rejection used to sit on `running`
    // until a shutdown somebody else requested came along to read it, so a
    // worker that had stopped polling left the process alive and `/readyz`
    // answering 200. The DEFECT is recovered here and only here: `awaitRun`
    // still holds it for the shutdown path, which is what reports it.
    stopped: () =>
      running
        .recoverDefect(() => Ok(undefined))
        .flatMap(() => (shutdown.tag === "asked" ? withdrawn() : OkAsync())),
    // `@temporalio/worker` exposes no public forced shutdown, so the only
    // escalation is to stop waiting: the kernel gets its thread back at its own
    // deadline and the worker winds down on Temporal's clock.
    drain: ask,
    stop: () => ask(shutdown.tag === "asked" ? shutdown.deadline : undefined),
  };
};
