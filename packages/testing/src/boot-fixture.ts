import type { Env, EnvironmentFor } from "@btravstack/config";
import {
  start,
  type KernelEnvironment,
  type RunningApp,
  type RuntimeInfoOf,
  type StartGate,
  type StartOptions,
} from "@btravstack/core";
import type { Module, Scope } from "@btravstack/di";

/**
 * `start`, as a test hands it out: the same signature and the same phantom
 * gate, minus `signals` (always off) — every application it starts is stopped
 * when the test ends.
 */
export type Boot = <X, E, N>(
  module: Module<X, E, N> & StartGate<X, N>,
  options?: Omit<StartOptions<EnvironmentFor<N> & KernelEnvironment>, "signals">,
) => RunningApp<E, RuntimeInfoOf<X>>;

/** What every `boot` in the fixture starts with; a call's own options win. */
export type BootDefaults = Omit<StartOptions, "signals">;

/**
 * A `test.extend` fixture that hands the test a {@link Boot} and stops every
 * application it started once the test is over — on every exit path, a failing
 * assertion included, which is what `test.extend`'s teardown is for.
 *
 * ```ts
 * export const it = test.extend<{ boot: Boot }>({
 *   boot: bootFixture({ env: { PORT: "0", HOST: "127.0.0.1" } }),
 * });
 *
 * it("answers", async ({ boot }) => {
 *   const app = boot(OrderApi);
 *   …
 * });
 * ```
 *
 * The defaults are a test's: `signals: false` always (process-wide handlers
 * would fight across a file), `probes: false`, `preDrainDelayMs: 0`, a
 * `stopTimeoutMs` far out of reach and a silent `onEvent` — each overridable by
 * `defaults` and again per call.
 *
 * Teardown is `stop()`, then `exited` is examined: a **`Defect`** fails the test
 * even when the test never looked at `exited`, while a modeled `Err` passes
 * through, since a startup failure is an outcome a test may be asserting.
 */
export const bootFixture =
  (defaults: BootDefaults = {}) =>
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures require a destructuring pattern; this one depends on no other fixture
  async ({}: object, use: (boot: Boot) => Promise<void>): Promise<void> => {
    const started: RunningApp<unknown, unknown>[] = [];

    // The gate is proven at each `boot` call site and invisible in this body,
    // where `X` is unresolved.
    const boot = ((module: Module<never, unknown, Scope | Env>, options = {}) => {
      const app = (
        start as unknown as (
          module: Module<never, unknown, Scope | Env>,
          options: StartOptions,
        ) => RunningApp<unknown, unknown>
      )(module, {
        preDrainDelayMs: 0,
        // Out of reach rather than zero, which is the opposite move from
        // `preDrainDelayMs` above and for the same goal: that one is a WAIT, so
        // removing it means making it nothing, while this one is a DEADLINE, so
        // removing it means putting it where a test's own `clock.advance` will
        // not cross it. Otherwise a spec that advances a fake clock to walk a
        // drain trips the stop deadline and reports `abandonedAt: "stop"`
        // before the finalisers it was asserting on have run. Override it to
        // assert the deadline itself.
        stopTimeoutMs: 600_000,
        onEvent: () => {},
        probes: false,
        ...defaults,
        ...options,
        signals: false,
      });
      started.push(app);
      return app;
    }) as unknown as Boot;

    await use(boot);

    // Every app is stopped before the first defect is thrown: one left
    // running keeps its listeners into the tests that follow.
    const defects: unknown[] = [];
    for (const app of started) {
      app.stop();
      const exit = await app.exited;
      if (exit.isDefect()) defects.push(exit.cause);
    }
    if (defects.length > 0) {
      // oxlint-disable-next-line unthrown/no-throw -- a defect is an unmodeled kernel failure and this is a test harness: the only way it reaches the test runner is as a throw
      throw defects[0];
    }
  };
