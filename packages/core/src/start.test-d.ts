import { Config, Env } from "@btravstack/config";
import { Module, Port, Provider, type Scope } from "@btravstack/di";
import { TestRuntimePort, testRuntime, type TestRuntimeInfo } from "@btravstack/testing";
import { OkAsync } from "unthrown";
import { expectTypeOf } from "vitest";

import { Clock } from "./clock.js";
import { IdGenerator } from "./id-generator.js";
import { RuntimePort, type Runtime, type Serving } from "./runtime.js";
import {
  start,
  type KernelEnvironment,
  type RunningApp,
  type StartEnvironment,
  type StartGate,
} from "./start.js";

class Greeting extends Port("Greeting")<{ readonly text: string }> {}
class TestClock extends Port("TestClock")<{ readonly now: () => number }> {}

const AppModule = Module("App")({
  provides: [Provider(Greeting)({ inject: {}, value: { text: "hello" } })],
  exports: [Greeting],
});

const serving: Serving = {
  drain: () => OkAsync(),
  stop: () => OkAsync(),
};

// A runtime is a service on a port declared over `RuntimePort`; the port
// carries the runtime's `Resolves` and `Info`, and the module exporting it is
// what `start` reads both back from.
class NeedsGreeting extends RuntimePort<Runtime<typeof Greeting, { readonly port: number }>> {}
class NeedsClock extends RuntimePort<Runtime<typeof TestClock>> {}

const needsGreeting: Runtime<typeof Greeting, { readonly port: number }> = {
  name: "resolves-greeting",
  resolves: [Greeting],
  start: () => OkAsync({ ...serving, info: { port: 8080 } }),
};

const needsClock: Runtime<typeof TestClock> = {
  name: "resolves-clock",
  resolves: [TestClock],
  start: () => OkAsync(serving),
};

// The gate is satisfied: the module exports the port the runtime resolves — and
// `Info` is read off the module, not passed in.
const Satisfied = Module("Satisfied")({
  imports: [AppModule],
  provides: [Provider(NeedsGreeting)({ inject: {}, value: needsGreeting })],
  exports: [Greeting, NeedsGreeting],
});
expectTypeOf(start(Satisfied)).toEqualTypeOf<RunningApp<never, { readonly port: number }>>();

// The gate bites: `Unsatisfied` does not export `TestClock`, so the marker
// intersected onto `module` is a sentence the argument cannot satisfy — and
// the sentence is what tsc prints as the parameter type it did not match.
const Unsatisfied = Module("Unsatisfied")({
  imports: [AppModule],
  provides: [Provider(NeedsClock)({ inject: {}, value: needsClock })],
  exports: [Greeting, NeedsClock],
});
// @ts-expect-error -- UNSATISFIED RUNTIME PORTS: the runtime resolves `TestClock`, which the module does not export
start(Unsatisfied);

// WHICH arm rejected it, pinned: the directive above accepts ANY error, so the
// sentence a reader is actually shown is asserted here or nowhere.
expectTypeOf<
  StartGate<Greeting | NeedsClock>
>().toEqualTypeOf<"UNSATISFIED RUNTIME PORTS — the runtime resolves a port the module does not export">();

// The other way the gate bites: a module that exports no runtime port at all.
// @ts-expect-error -- NO RUNTIME: `AppModule` exports no port declared over `RuntimePort`
start(AppModule);
expectTypeOf<
  StartGate<Greeting>
>().toEqualTypeOf<"NO RUNTIME — the module exports no port declared over RuntimePort">();

// The gate that fires FIRST, and the one a newcomer meets most: a root whose
// own providers read a port nothing in the graph provides. Before it existed,
// this printed `Type 'Clock' is not assignable to type 'Scope'` — an internal
// phantom — or, when the port was missing from `exports` too, the RUNTIME
// PORTS sentence, which diagnoses the second mistake and hides the first.
const Unprovided = Module("Unprovided")({
  needs: [Greeting],
  provides: [
    Provider(NeedsGreeting)({
      inject: { greeting: Greeting },
      value: needsGreeting,
    }),
  ],
  exports: [NeedsGreeting],
});
// @ts-expect-error -- UNSATISFIED DEPENDENCIES: nothing in the graph provides `Greeting`
start(Unprovided);
// Both mistakes are present — `Greeting` is provided by nobody AND missing from
// `exports`, which the runtime resolves — and the FIRST one is what prints.
// The port is named by its ID, not by its type: a starter's own generic port
// expands to hundreds of characters of the caller's schema and truncates
// before the name is reached, where `"Greeting"` never does.
expectTypeOf<StartGate<NeedsGreeting, Greeting>>().toEqualTypeOf<{
  readonly "UNSATISFIED DEPENDENCIES — nothing provides": "Greeting";
}>();

// `Scope`, `Env`, `Clock` and `IdGenerator` are what the kernel itself
// discharges, so a module needing them is satisfied rather than reported.
expectTypeOf<
  StartGate<Greeting | NeedsGreeting, Scope | Env | Clock | IdGenerator>
>().toEqualTypeOf<unknown>();

// A runtime that resolves nothing works against any module: `InstanceType<never>` is
// `never`, and `[never] extends [X]` holds for every `X`. `testRuntime` ships
// its own module, so nothing else needs composing.
expectTypeOf(start(testRuntime().module)).toEqualTypeOf<RunningApp<never, TestRuntimeInfo>>();

// A per-unit fork's needs are no longer this gate's concern at all: a `fork`
// module is forked over the application context, so its needs are exactly
// what a starter's own `needs` channel already asks the composition root
// to supply — di's ordinary `UNSATISFIED DEPENDENCIES` gate covers that,
// with no arm of `StartGate` involved.
class Span extends Port("GateSpan")<{ readonly note: string }> {}

// A runtime's `resolves` is checked against the module's own exports only —
// `Span` here is never exported by `SpanApp`, so the runtime naming it is
// rejected the same way `NeedsClock` was above, whether or not `Span` also
// happens to be a port only a unit's own fork would ever build.
class NeedsSpan extends RuntimePort<Runtime<typeof Span>> {}

const needsSpan: Runtime<typeof Span> = {
  name: "resolves-span",
  resolves: [Span],
  start: () => OkAsync(serving),
};

const SpanApp = Module("SpanApp")({
  imports: [AppModule],
  provides: [Provider(NeedsSpan)({ inject: {}, value: needsSpan })],
  exports: [Greeting, NeedsSpan],
});
// @ts-expect-error -- UNSATISFIED RUNTIME PORTS: `Span` is not among `SpanApp`'s exports
start(SpanApp);

// `env` is typed by what the module reads: a `Config` provider names its
// variables in its needs, and `start` turns them into the record it accepts,
// beside the kernel's own.
const DatabaseConfig = Config.provider("StartDatabaseConfig")(
  Config.object({
    url: Config.string("DATABASE_URL"),
    poolSize: Config.integer("DATABASE_POOL_SIZE", { default: 8 }),
  }),
);
const reading = Module("StartReadingApp")({
  needs: [Env],
  imports: [testRuntime().module],
  provides: [DatabaseConfig],
  exports: [TestRuntimePort],
});

start(reading, { env: { DATABASE_URL: "postgres://db", PROBE_PORT: "0" } });
// @ts-expect-error DATABASE_URL is required: nothing defaults or pins it
start(reading, { env: { DATABASE_POOL_SIZE: "4" } });
// @ts-expect-error a misspelt variable is one no reader names
start(reading, { env: { DATABASE_URL: "postgres://db", DATABSE_POOL_SIZE: "4" } });

expectTypeOf<StartEnvironment<typeof reading>>().toEqualTypeOf<
  { readonly DATABASE_URL: string } & {
    readonly DATABASE_POOL_SIZE?: string | undefined;
  } & KernelEnvironment
>();

// A reader that names nothing — `Env` injected whole — opens the record again.
const unnamed = Module("StartUnnamedApp")({
  needs: [Env],
  imports: [testRuntime().module],
  provides: [
    Provider(Port("StartRaw")<string>)({
      inject: { env: Env },
      sync: ({ env }) => env["ANYTHING"] ?? "",
    }),
  ],
  exports: [TestRuntimePort],
});

start(unnamed, { env: { ANYTHING: "goes", ELSE: "too" } });

// Application-scoped infrastructure reaches a unit with no forwarding: the unit
// module declares no `needs`, its provider's `inject` is what it owes, and the
// root discharges it by providing the port — nothing is re-exported for it.
class RequestHandle extends Port("RequestHandle")<{ readonly greeting: string }> {}
const handle = Provider(RequestHandle)({
  inject: { greeting: Greeting },
  sync: ({ greeting }) => ({ greeting: greeting.text }),
});
const InferredUnit = Module("InferredUnit")({ provides: [handle], exports: [RequestHandle] });
const inferredRuntime = testRuntime("inferred", { unit: InferredUnit });
expectTypeOf(
  start(
    Module("InferredRoot")({
      imports: [inferredRuntime.module, AppModule],
      exports: [TestRuntimePort],
    }),
  ),
).toEqualTypeOf<RunningApp<never, TestRuntimeInfo>>();

// Configuration is application-scoped. A `Config.provider` cannot sit in a unit
// module at all — its `ConfigInvalid` channel is refused by `AnyUnitModule` —
// and a provider reading `Env` itself would read it per unit, so the need it
// carries is a refusal nothing provides, and `start` names it.
class UnitLimit extends Port("UnitLimit")<number> {}
const ConfiguringUnit = Module("ConfiguringUnit")({
  provides: [
    Provider(UnitLimit)({ inject: { env: Env }, sync: ({ env }) => Number(env["APP_LIMIT"]) }),
  ],
  exports: [UnitLimit],
});
start(
  // @ts-expect-error — UNIT READS CONFIGURATION: Env is application-scoped
  Module("ConfiguringRoot")({
    imports: [testRuntime("configuring", { unit: ConfiguringUnit }).module],
    exports: [TestRuntimePort],
  }),
);

// An application-scoped provider cannot capture a unit-scoped port: the root
// never holds what a unit module provides, so the capture is an unmet need.
const capturing = Provider(TestClock)({
  inject: { handle: RequestHandle },
  sync: () => ({ now: () => 0 }),
});
start(
  // @ts-expect-error — UNSATISFIED DEPENDENCIES: RequestHandle exists only inside a unit
  Module("CapturingRoot")({
    imports: [inferredRuntime.module, AppModule],
    provides: [capturing],
    exports: [TestRuntimePort],
  }),
);

// `Clock` and `IdGenerator` are seeded by `start` itself, so a module whose
// providers inject them passes the gate without providing either.
const TimedApp = Module("TimedApp")({
  imports: [testRuntime().module],
  provides: [
    Provider(Greeting)({
      inject: { clock: Clock, ids: IdGenerator },
      sync: ({ clock, ids }) => ({ text: `${ids()}@${clock.now().toString()}` }),
    }),
  ],
  exports: [Greeting, TestRuntimePort],
});
expectTypeOf(start(TimedApp)).toEqualTypeOf<RunningApp<never, TestRuntimeInfo>>();
expectTypeOf<StartGate<TestRuntimePort, Clock | IdGenerator>>().toEqualTypeOf<unknown>();
