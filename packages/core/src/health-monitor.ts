import { OkAsync, allAsync, type AsyncResult } from "unthrown";

import type { ClockService } from "./clock.js";
import { runHealthChecks, type HealthCheck, type HealthReport } from "./health.js";

type Cached =
  | { readonly tag: "empty" }
  | { readonly tag: "evaluating"; readonly pending: AsyncResult<HealthReport, never> }
  | { readonly tag: "fresh"; readonly report: HealthReport; readonly checkedAt: Temporal.Instant };

const cachedCheck = (
  check: HealthCheck,
  clock: ClockService,
): (() => AsyncResult<HealthReport, never>) => {
  const interval = typeof check.readiness === "object" ? check.readiness.intervalMs : 1000;
  let state: Cached = { tag: "empty" };
  return () => {
    if (!Number.isFinite(interval) || interval <= 0) {
      return OkAsync({
        status: "unhealthy",
        components: [
          {
            name: check.name,
            status: "unhealthy",
            reason: "readiness interval must be a positive finite number",
          },
        ],
      });
    }
    if (state.tag === "evaluating") return state.pending;
    if (
      state.tag === "fresh" &&
      clock.now().since(state.checkedAt).total("milliseconds") < interval
    )
      return OkAsync(state.report);
    // Cache the bounded report, rather than the dependency's potentially
    // never-settling operation, so a timeout can recover on the next interval.
    const pending = runHealthChecks([check]).map((report) => {
      state = { tag: "fresh", report, checkedAt: clock.now() };
      return report;
    });
    state = { tag: "evaluating", pending };
    return pending;
  };
};

/** Per-application checks; only readiness contributors retain a cached report. */
export const healthMonitor = (checks: readonly HealthCheck[], clock: ClockService) => {
  const entries = checks.map((check) => ({
    readiness: Boolean(check.readiness),
    run: check.readiness ? cachedCheck(check, clock) : () => runHealthChecks([check]),
  }));
  return {
    health: (): AsyncResult<HealthReport, never> =>
      allAsync(entries.map((entry) => entry.run())).map((reports) => ({
        status: reports.every((report) => report.status === "healthy") ? "healthy" : "unhealthy",
        components: reports.flatMap((report) => report.components),
      })),
    readiness: (): AsyncResult<boolean, never> =>
      allAsync(entries.filter((entry) => entry.readiness).map((entry) => entry.run())).map(
        (reports) => reports.every((report) => report.status === "healthy"),
      ),
  };
};
