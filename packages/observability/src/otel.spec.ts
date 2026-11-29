import {
  Instrumentations,
  Meter,
  Observers,
  SPAN_STATUS,
  Tracer,
  observe,
  observed,
} from "@btravstack/core";
import { Module, Port, Provider, type Context } from "@btravstack/di";
import {
  TestRuntimePort,
  bootFixture,
  createFakeClock,
  testRuntime,
  type Boot,
} from "@btravstack/testing";
import { metrics, trace } from "@opentelemetry/api";
import * as sdkMetrics from "@opentelemetry/sdk-metrics";
import { BatchSpanProcessor, type ReadableSpan, type SpanExporter } from "@opentelemetry/sdk-trace";
import { Err, Ok, OkAsync, fromSafePromise } from "unthrown";
import { describe, expect, test } from "vitest";

import { diagnosticPolicy, sensitiveDiagnostics } from "./diagnostics.js";
import { UnitSpan, UnitSpanModule, otel } from "./otel.js";

/**
 * An exporter whose memory SURVIVES its own shutdown — `InMemorySpanExporter`
 * clears on `shutdown()`, which is exactly when the flush under test delivers.
 */
type Keeper = { readonly exporter: SpanExporter; readonly seen: () => readonly ReadableSpan[] };

const it = test.extend<{ boot: Boot; spans: Keeper }>({
  boot: bootFixture(),
  // oxlint-disable-next-line no-empty-pattern -- depends on no other fixture
  spans: async ({}, use) => {
    // Without these, the SDK's env defaults stand up OTLP metric and log
    // exporters whose shutdown retries a collector that is not there — the
    // spans pipeline is the only one under test here.
    process.env["OTEL_METRICS_EXPORTER"] = "none";
    process.env["OTEL_LOGS_EXPORTER"] = "none";
    const kept: ReadableSpan[] = [];
    await use({
      exporter: {
        export: (spans, resultCallback) => {
          kept.push(...spans);
          resultCallback({ code: 0 });
        },
        shutdown: () => Promise.resolve(),
      },
      seen: () => kept,
    });
    // The api's globals register ONCE per process; without this, only the
    // first test's SDK would ever receive a span. One `otel()` per process is
    // the real-world contract too — the SDK's own.
    trace.disable();
    metrics.disable();
    delete process.env["OTEL_METRICS_EXPORTER"];
    delete process.env["OTEL_LOGS_EXPORTER"];
  },
});

/** An hour of batch delay: a span reaches the exporter only if shutdown flushed. */
const batchedOtel = (spans: Keeper) =>
  otel({
    spanProcessors: [
      new BatchSpanProcessor({ exporter: spans.exporter, scheduledDelayMillis: 3_600_000 }),
    ],
  });

describe("otel", () => {
  it.for([
    {
      name: "production",
      diagnostics: diagnosticPolicy(),
      traceId: "Synthetic.Person.716",
      tenantId: "tenant@example.invalid",
      expectedTrace: "[redacted]",
      expectedTenant: undefined,
    },
    {
      name: "opaque",
      diagnostics: diagnosticPolicy(),
      traceId: "1234567890abcdef1234567890abcdef",
      tenantId: "0192b5b0-0000-7000-8000-000000000002",
      expectedTrace: "1234567890abcdef1234567890abcdef",
      expectedTenant: "0192b5b0-0000-7000-8000-000000000002",
    },
    {
      name: "sensitive",
      diagnostics: sensitiveDiagnostics,
      traceId: "Synthetic.Person.716",
      tenantId: "tenant@example.invalid",
      expectedTrace: "Synthetic.Person.716",
      expectedTenant: "tenant@example.invalid",
    },
  ])(
    "projects $name correlation consistently onto unit and observed spans",
    async ({ diagnostics, traceId, tenantId, expectedTrace, expectedTenant }, { boot, spans }) => {
      // GIVEN
      const runtime = testRuntime("test");
      const App = Module("CorrelationPolicyApp")({
        imports: [
          otel({
            diagnostics,
            spanProcessors: [new BatchSpanProcessor({ exporter: spans.exporter })],
          }),
          runtime.module,
        ],
        exports: [TestRuntimePort, Tracer, Observers],
      });
      const app = boot(App);
      await runtime.untilStarted();
      const observers = (runtime.host().ctx as unknown as Context<Observers>).get(Observers);
      const id = "0192b5b0-0000-7000-8000-000000000001";

      // WHEN
      const outcome = await runtime
        .host()
        .run({ kind: "test", id, traceId, tenantId }, (unit) =>
          unit
            .fork(UnitSpanModule as never, [])
            .flatMap(() =>
              observed(observers, { component: "cache", name: "get", attributes: {} }, () =>
                OkAsync("hit"),
              ),
            ),
        );
      app.stop();
      await app.exited;

      // THEN
      const correlation = {
        "btravstack.unit_id": expect.stringMatching(
          /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,
        ),
        "btravstack.trace_id": expectedTrace,
        ...(expectedTenant === undefined ? {} : { "btravstack.tenant_id": expectedTenant }),
      };
      expect({ outcome, spans: spans.seen().map((span) => span.attributes) }).toEqual({
        outcome: expect.toBeOkWith("hit"),
        spans: [correlation, correlation],
      });
    },
  );

  it.for([
    {
      name: "accepted",
      detailsStatus: 201,
      settledStatus: 202,
      accessor: false,
      spanStatus: { status: 201 },
      metricStatus: { status: 202 },
    },
    {
      name: "rejected",
      detailsStatus: "secret@example.invalid",
      settledStatus: "secret@example.invalid",
      accessor: false,
      spanStatus: {},
      metricStatus: {},
    },
    {
      name: "accessor",
      detailsStatus: 201,
      settledStatus: 202,
      accessor: true,
      spanStatus: {},
      metricStatus: {},
    },
  ])(
    "filters original span and metric attributes with $name overrides without evaluating getters",
    async ({ detailsStatus, settledStatus, accessor, spanStatus, metricStatus }, { spans }) => {
      // GIVEN
      let getterReads = 0;
      const ignored = {
        enumerable: true,
        get: () => {
          getterReads += 1;
          // oxlint-disable-next-line unthrown/no-throw -- ignored diagnostic accessors must never execute
          throw new Error("getter@example.invalid");
        },
      };
      const attributes = Object.defineProperties({ method: "GET", status: 200 }, { ignored });
      const details = Object.defineProperties(
        { detail: "wire", status: detailsStatus },
        { ignored, ...(accessor ? { status: ignored } : {}) },
      );
      const settled = Object.defineProperties(
        { attempt: 2, status: settledStatus },
        { ignored, ...(accessor ? { status: ignored } : {}) },
      );
      const diagnostics = diagnosticPolicy({
        messages: ["http.request"],
        fields: {
          method: ["GET"],
          status: { min: 100, max: 299 },
          detail: ["wire"],
          attempt: { min: 0, max: 3 },
        },
      });
      const reader = new (class extends sdkMetrics.MetricReader {
        protected onShutdown = (): Promise<void> => Promise.resolve();
        protected onForceFlush = (): Promise<void> => Promise.resolve();
      })();

      // WHEN
      const collected = await Module.scoped(
        otel({
          diagnostics,
          metricReaders: [reader],
          spanProcessors: [new BatchSpanProcessor({ exporter: spans.exporter })],
        }),
        (ctx) =>
          observed(
            ctx.get(Observers),
            { component: "http", name: "request", attributes, details },
            () => OkAsync("done"),
            { ok: () => ({ outcome: "ok", attributes: settled }) },
          ).flatMap(() => fromSafePromise(reader.collect())),
      );

      // THEN
      expect({
        getterReads,
        spans: spans.seen().map((span) => ({ name: span.name, attributes: span.attributes })),
        metrics: collected.map(({ resourceMetrics }) =>
          resourceMetrics.scopeMetrics
            .flatMap((scope) => scope.metrics)
            .map((metric) => ({
              name: metric.descriptor.name,
              attributes: metric.dataPoints.map((point) => point.attributes),
            }))
            .toSorted((left, right) => left.name.localeCompare(right.name)),
        ),
      }).toEqual({
        getterReads: 0,
        spans: [
          { name: "http.request", attributes: { method: "GET", detail: "wire", ...spanStatus } },
        ],
        metrics: expect.toBeOkWith([
          {
            name: "btravstack.http.duration",
            attributes: [{ method: "GET", attempt: 2, outcome: "ok", ...metricStatus }],
          },
          {
            name: "btravstack.http.operations",
            attributes: [{ method: "GET", attempt: 2, outcome: "ok", ...metricStatus }],
          },
        ]),
      });
    },
  );

  it.for([
    { failure: "bigint", deferred: false },
    { failure: "circular", deferred: false },
    { failure: "bigint", deferred: true },
    { failure: "circular", deferred: true },
  ])(
    "ends an operation with an unserialisable $failure cause (deferred: $deferred)",
    async ({ failure, deferred }, { boot, spans }) => {
      // GIVEN
      const circular: { self?: unknown } = {};
      circular.self = circular;
      const cause = failure === "bigint" ? 1n : circular;
      const runtime = testRuntime("test");
      const App = Module("OtelUnserialisableApp")({
        imports: [
          otel({
            diagnostics: sensitiveDiagnostics,
            spanProcessors: [new BatchSpanProcessor({ exporter: spans.exporter })],
          }),
          runtime.module,
        ],
        exports: [TestRuntimePort, Observers],
      });
      const app = boot(App);
      await runtime.untilStarted();
      const observers = (runtime.host().ctx as unknown as Context<Observers>).get(Observers);
      const work = () =>
        observed(observers, { component: "cache", name: "get", attributes: {} }, () =>
          fromSafePromise(Promise.reject(cause)),
        );

      // WHEN
      const result = await (deferred
        ? runtime.host().run({ kind: "test", id: "unserialisable" }, work)
        : work());
      app.stop();
      const exited = await app.exited;

      // THEN
      expect({
        result,
        exited,
        spans: spans.seen().map((span) => ({
          name: span.name,
          status: span.status,
          events: span.events.map(({ name, attributes }) => ({ name, attributes })),
        })),
      }).toEqual({
        result: expect.toBeDefectWith(cause),
        exited: expect.toBeOkWith(expect.objectContaining({ reason: "runtimeStopped" })),
        spans: [
          {
            name: "cache.get",
            status: { code: SPAN_STATUS.error },
            events: [
              { name: "exception", attributes: { "exception.message": "[unserialisable]" } },
            ],
          },
        ],
      });
    },
  );

  it("drops a failure from deferred span setup without changing application work", async ({
    boot,
    spans,
  }) => {
    // GIVEN
    const runtime = testRuntime("test");
    const App = Module("OtelBrokenDeferredObserverApp")({
      imports: [
        otel({
          diagnostics: {
            ...sensitiveDiagnostics,
            message: () => {
              // oxlint-disable-next-line unthrown/no-throw -- a broken observer must not escape its deferred isolation boundary
              throw new Error("broken diagnostic policy");
            },
          },
          spanProcessors: [new BatchSpanProcessor({ exporter: spans.exporter })],
        }),
        runtime.module,
      ],
      exports: [TestRuntimePort, Observers],
    });
    const app = boot(App);
    await runtime.untilStarted();
    const observers = (runtime.host().ctx as unknown as Context<Observers>).get(Observers);

    // WHEN
    const result = await runtime
      .host()
      .run({ kind: "test", id: "broken-observer" }, () =>
        observed(observers, { component: "cache", name: "get", attributes: {} }, () =>
          OkAsync("done"),
        ),
      );
    app.stop();
    const exited = await app.exited;

    // THEN
    expect({ result, exited, spans: spans.seen() }).toEqual({
      result: expect.toBeOkWith("done"),
      exited: expect.toBeOkWith(expect.objectContaining({ reason: "runtimeStopped" })),
      spans: [],
    });
  });

  it("exports minimized exception diagnostics and leaves an unknown failure a defect", async ({
    spans,
  }) => {
    // GIVEN
    const cause = new Error("top@example.invalid", { cause: new Error("nested@example.invalid") });
    Object.assign(cause, { attached: "attached@example.invalid" });
    const diagnostics = diagnosticPolicy({
      messages: ["http.request"],
      fields: { status: { min: 100, max: 599 } },
    });
    // WHEN
    const result = await Module.scoped(
      otel({ diagnostics, spanProcessors: [new BatchSpanProcessor({ exporter: spans.exporter })] }),
      (ctx) =>
        observed(
          ctx.get(Observers),
          {
            component: "http",
            name: "request",
            attributes: { status: 500 },
            details: { path: "path@example.invalid" },
          },
          () => fromSafePromise(Promise.reject(cause)),
        ),
    );
    // THEN
    expect({
      result: result.tag,
      original: cause.message,
      spans: spans.seen().map((span) => ({
        name: span.name,
        attributes: span.attributes,
        status: span.status,
        events: span.events.map(({ name, attributes }) => ({ name, attributes })),
      })),
    }).toEqual({
      result: "Defect",
      original: "top@example.invalid",
      spans: [
        {
          name: "http.request",
          attributes: { status: 500 },
          status: { code: SPAN_STATUS.error },
          events: [
            { name: "exception", attributes: { "exception.message": '{"code":"unknown"}' } },
          ],
        },
      ],
    });
  });

  it("opens a span per unit and flushes it out on the scope's close", async ({ boot, spans }) => {
    // GIVEN an app whose unit module opens a span, exporting through a batch
    // processor an hour from its next scheduled export
    const runtime = testRuntime("test", { unit: UnitSpanModule });
    const App = Module("OtelApp")({
      imports: [batchedOtel(spans), runtime.module],
      exports: [TestRuntimePort, Tracer],
    });
    const clock = createFakeClock();
    const app = boot(App, { clock });
    await runtime.untilStarted();

    // WHEN a unit runs and the app exits — the flush window — with the
    // pre-drain delay advanced on a clock the test owns, never waited
    const unit = runtime.submit<string>();
    unit.settle(Ok("done"));
    await unit.result;
    app.requestDrain();
    await clock.advance(5_000);
    await app.exited;

    // THEN the span left the process anyway — release flushed it — named for
    // the unit and correlated with the ambient record's own ids
    const exported = spans.seen().map((span) => ({
      name: span.name,
      unitCorrelated: typeof span.attributes["btravstack.unit_id"] === "string",
      traceCorrelated: typeof span.attributes["btravstack.trace_id"] === "string",
    }));
    expect(exported).toEqual([{ name: "unit", unitCorrelated: true, traceCorrelated: true }]);
  });

  it("marks the span of a unit whose work failed", async ({ boot, spans }) => {
    // GIVEN a serving app whose unit module opens a span
    const runtime = testRuntime("test", { unit: UnitSpanModule });
    const App = Module("OtelFailedApp")({
      imports: [batchedOtel(spans), runtime.module],
      exports: [TestRuntimePort, Tracer],
    });
    const clock = createFakeClock();
    const app = boot(App, { clock });
    await runtime.untilStarted();

    // WHEN a unit settles Err and the app exits, flushing the span
    const unit = runtime.submit<string, "declined">();
    unit.settle(Err("declined"));
    await unit.result;
    app.requestDrain();
    await clock.advance(5_000);
    await app.exited;

    // THEN the unit's span says it failed
    expect(spans.seen().map((span) => ({ name: span.name, status: span.status }))).toEqual([
      { name: "unit", status: { code: SPAN_STATUS.error } },
    ]);
  });

  it("marks the span of a unit the kernel aborted", async ({ boot, spans }) => {
    // GIVEN a serving app whose unit module opens a span, with one unit open
    const runtime = testRuntime("test", { unit: UnitSpanModule });
    const App = Module("OtelAbortedApp")({
      imports: [batchedOtel(spans), runtime.module],
      exports: [TestRuntimePort, Tracer],
    });
    const clock = createFakeClock();
    const app = boot(App, { clock });
    await runtime.untilStarted();
    const unit = runtime.submit<string>();
    unit.signal.addEventListener("abort", () => unit.settle(Ok("late")), { once: true });

    // WHEN a drain runs out its deadline — which aborts the open unit — and
    // the work answers the abort by finishing anyway
    app.requestDrain();
    await clock.advance(5_000);
    await clock.advance(20_000);
    await app.exited;

    // THEN the unit's span says it was aborted, whatever the work answered
    expect(spans.seen().map((span) => ({ name: span.name, status: span.status }))).toEqual([
      { name: "unit", status: { code: SPAN_STATUS.error, message: "aborted" } },
    ]);
  });

  it("marks the span of a unit whose scope failed to build", async ({ boot, spans }) => {
    // GIVEN a unit module whose sibling provider throws once the span is open
    class Doomed extends Port("OtelSpecDoomed")<string> {}
    const DoomedUnit = Module("OtelSpecDoomedUnit")({
      imports: [UnitSpanModule],
      provides: [
        Provider(Doomed)({
          inject: { span: UnitSpan },
          sync: () => {
            // oxlint-disable-next-line unthrown/no-throw -- the subject under test: a fork whose construction fails after the unit span opened
            throw new Error("construction-boom");
          },
        }),
      ],
      exports: [Doomed],
    });
    const runtime = testRuntime("test", { unit: DoomedUnit });
    const App = Module("OtelDoomedApp")({
      imports: [batchedOtel(spans), runtime.module],
      exports: [TestRuntimePort, Tracer],
    });
    const clock = createFakeClock();
    const app = boot(App, { clock });
    await runtime.untilStarted();

    // WHEN a unit's fork fails to build — its partial scope is torn down
    // before the work has settled — and the app exits, flushing the span
    await runtime.submit<string>().result;
    app.requestDrain();
    await clock.advance(5_000);
    await app.exited;

    // THEN the unit's span says it failed, rather than ending unmarked
    expect(spans.seen().map((span) => ({ name: span.name, status: span.status }))).toEqual([
      { name: "unit", status: { code: SPAN_STATUS.error } },
    ]);
  });

  it("parents an operation started before the unit span on it, whatever the import order", async ({
    boot,
    spans,
  }) => {
    // GIVEN a unit module importing a provider that reads the cache while it
    // is built, listed BEFORE the span module — so di starts it first
    class Warmed extends Port("OtelSpecWarmed")<string> {}
    const Warmer = Module("OtelSpecWarmer")({
      needs: [Observers],
      provides: [
        Provider(Warmed)({
          inject: { observers: Observers },
          make: ({ observers }) =>
            observed(observers, { component: "cache", name: "get", attributes: {} }, () =>
              fromSafePromise(Promise.resolve("hit")),
            ),
        }),
      ],
      exports: [Warmed],
    });
    const WarmUnit = Module("OtelSpecWarmUnit")({
      imports: [Warmer, UnitSpanModule],
      exports: [Warmed, UnitSpan],
    });
    const runtime = testRuntime("test", { unit: WarmUnit });
    const App = Module("OtelWarmApp")({
      imports: [batchedOtel(spans), runtime.module],
      exports: [TestRuntimePort, Tracer, Observers],
    });
    const clock = createFakeClock();
    const app = boot(App, { clock });
    await runtime.untilStarted();

    // WHEN a unit runs to completion and the app exits, flushing the spans
    const unit = runtime.submit<string>();
    unit.settle(Ok("done"));
    await unit.result;
    app.requestDrain();
    await clock.advance(5_000);
    await app.exited;

    // THEN the read is still the unit span's child
    const byName = new Map(spans.seen().map((span) => [span.name, span]));
    expect({
      names: [...byName.keys()].toSorted(),
      childOfUnit:
        byName.get("cache.get")?.parentSpanContext?.spanId ===
        byName.get("unit")?.spanContext().spanId,
    }).toEqual({ names: ["cache.get", "unit"], childOfUnit: true });
  });

  it("parents an operation settled synchronously by a provider built before the unit span", async ({
    boot,
    spans,
  }) => {
    // GIVEN a unit module importing a provider that starts AND settles an
    // operation inside its own sync factory, listed before the span module
    class Primed extends Port("OtelSpecPrimed")<string> {}
    const Primer = Module("OtelSpecPrimer")({
      needs: [Observers],
      provides: [
        Provider(Primed)({
          inject: { observers: Observers },
          sync: ({ observers }) => {
            observe(observers, { component: "cache", name: "get", attributes: {} })({
              outcome: "ok",
            });
            return "primed";
          },
        }),
      ],
      exports: [Primed],
    });
    const PrimedUnit = Module("OtelSpecPrimedUnit")({
      imports: [Primer, UnitSpanModule],
      exports: [Primed, UnitSpan],
    });
    const runtime = testRuntime("test", { unit: PrimedUnit });
    const App = Module("OtelPrimedApp")({
      imports: [batchedOtel(spans), runtime.module],
      exports: [TestRuntimePort, Tracer, Observers],
    });
    const clock = createFakeClock();
    const app = boot(App, { clock });
    await runtime.untilStarted();

    // WHEN a unit runs to completion and the app exits, flushing the spans
    const unit = runtime.submit<string>();
    unit.settle(Ok("done"));
    await unit.result;
    app.requestDrain();
    await clock.advance(5_000);
    await app.exited;

    // THEN the read is the unit span's child even though it had ended before
    // the unit span existed
    const byName = new Map(spans.seen().map((span) => [span.name, span]));
    expect({
      names: [...byName.keys()].toSorted(),
      childOfUnit:
        byName.get("cache.get")?.parentSpanContext?.spanId ===
        byName.get("unit")?.spanContext().spanId,
    }).toEqual({ names: ["cache.get", "unit"], childOfUnit: true });
  });

  it("parents an operation inside a unit on that unit's span", async ({ boot, spans }) => {
    // GIVEN a serving app with the SDK composed, and a unit that forks the
    // span module and then runs a cache read the way `@btravstack/cache` does
    const runtime = testRuntime("test");
    const App = Module("OtelParentApp")({
      imports: [batchedOtel(spans), runtime.module],
      exports: [TestRuntimePort, Tracer, Observers],
    });
    const clock = createFakeClock();
    const app = boot(App, { clock });
    await runtime.untilStarted();
    const observers = (runtime.host().ctx as unknown as Context<Observers>).get(Observers);

    // WHEN the unit runs to completion and the app exits, flushing the spans
    await runtime
      .host()
      .run({ kind: "test", id: "parented" }, (unit) =>
        unit
          .fork(UnitSpanModule as never, [])
          .flatMap(() =>
            observed(observers, { component: "cache", name: "get", attributes: {} }, () =>
              OkAsync("hit"),
            ),
          ),
      );
    app.requestDrain();
    await clock.advance(5_000);
    await app.exited;

    // THEN the read is the unit span's child, in its trace, carrying its ids
    const byName = new Map(spans.seen().map((span) => [span.name, span]));
    const read = byName.get("cache.get");
    const unit = byName.get("unit");
    expect({
      names: [...byName.keys()].toSorted(),
      childOfUnit: read?.parentSpanContext?.spanId === unit?.spanContext().spanId,
      sameTrace: read?.spanContext().traceId === unit?.spanContext().traceId,
      unitId: read?.attributes["btravstack.unit_id"],
      sameUnit: read?.attributes["btravstack.unit_id"] === unit?.attributes["btravstack.unit_id"],
    }).toEqual({
      names: ["cache.get", "unit"],
      childOfUnit: true,
      sameTrace: true,
      unitId: expect.any(String),
      sameUnit: true,
    });
  });

  it("opens an unattributed span when no ambient unit is present", async ({ spans }) => {
    // GIVEN the otel module built outside any unit, and the span module
    // forked over it by hand
    const result = await Module.scoped(batchedOtel(spans), (ctx) =>
      Module.forkScope(ctx, UnitSpanModule, (fork) => {
        fork.get(UnitSpan);
        return OkAsync("forked");
      }),
    );

    // THEN the fork ran and the span carried no unit attributes — read after
    // the scope closed, which is what ended and flushed it
    const projected = {
      result,
      spans: spans.seen().map((span) => ({
        name: span.name,
        attributed: "btravstack.unit_id" in span.attributes,
      })),
    };
    expect(projected).toEqual({
      result: expect.objectContaining({ value: "forked" }),
      spans: [{ name: "unit", attributed: false }],
    });
  });

  it("hands back OTel's own meter, ready to count", async ({ spans }) => {
    // GIVEN the otel module built and its Meter read
    const counted = await Module.scoped(batchedOtel(spans), (ctx) => {
      const counter = ctx.get(Meter).createCounter("otel.spec.count");
      counter.add(1);
      return OkAsync("counted");
    });

    // THEN the meter accepted the count without a throw
    expect(counted).toBeOkWith("counted");
  });

  it("records an operation's duration in seconds, on seconds buckets", async ({ spans }) => {
    // GIVEN the otel module collecting metrics through a reader the test owns
    const reader = new (class extends sdkMetrics.MetricReader {
      protected onShutdown = (): Promise<void> => Promise.resolve();
      protected onForceFlush = (): Promise<void> => Promise.resolve();
    })();

    // WHEN an operation is observed and the meter collected
    const collected = await Module.scoped(
      otel({
        spanProcessors: [new BatchSpanProcessor({ exporter: spans.exporter })],
        metricReaders: [reader],
      }),
      (ctx) =>
        observed(ctx.get(Observers), { component: "cache", name: "get", attributes: {} }, () =>
          OkAsync("hit"),
        ).flatMap(() => fromSafePromise(reader.collect())),
    );

    // THEN the histogram is in seconds, bucketed for seconds, and an instant
    // operation lands under a second
    const histogram = collected
      .map(({ resourceMetrics }) =>
        resourceMetrics.scopeMetrics
          .flatMap((scope) => scope.metrics)
          .find((metric) => metric.descriptor.name === "btravstack.cache.duration"),
      )
      .map((metric) => {
        const point = metric?.dataPoints[0]?.value as sdkMetrics.Histogram | undefined;
        return {
          unit: metric?.descriptor.unit,
          firstBoundary: point?.buckets.boundaries[0],
          underASecond: (point?.sum ?? Infinity) < 1,
        };
      });
    expect(histogram).toBeOkWith({ unit: "s", firstBoundary: 0.005, underASecond: true });
  });

  it("counts an operation observed after the SDK started, though one ran before it", async ({
    spans,
  }) => {
    // GIVEN a contribution that observes an operation while the SDK is still
    // loading its instrumentations — before any meter provider is registered
    const reader = new (class extends sdkMetrics.MetricReader {
      protected onShutdown = (): Promise<void> => Promise.resolve();
      protected onForceFlush = (): Promise<void> => Promise.resolve();
    })();
    const operation = { component: "early", name: "get", attributes: {} };
    const early = Module("Early")({
      provides: [
        Provider.member(Instrumentations)({
          inject: { observers: Observers },
          sync:
            ({ observers }) =>
            () => {
              observe(observers, operation)({ outcome: "ok" });
              return Promise.resolve(undefined);
            },
        }),
      ],
      exports: [Instrumentations],
    });

    // WHEN the same component is observed again once the scope is open
    const collected = await Module.scoped(
      Module("Root")({
        imports: [
          early,
          otel({
            spanProcessors: [new BatchSpanProcessor({ exporter: spans.exporter })],
            metricReaders: [reader],
          }),
        ],
        exports: [Observers],
      }),
      (ctx) => {
        observe(ctx.get(Observers), operation)({ outcome: "ok" });
        return fromSafePromise(reader.collect());
      },
    );

    // THEN that second operation is a point: the instrument minted from the
    // no-op meter was not kept
    expect(
      collected.map(({ resourceMetrics }) =>
        resourceMetrics.scopeMetrics
          .flatMap((scope) => scope.metrics)
          .filter((metric) => metric.descriptor.name === "btravstack.early.operations")
          .flatMap((metric) => metric.dataPoints.map((point) => point.value)),
      ),
    ).toBeOkWith([1]);
  });

  it("registers an instrumentation a starter contributed", async ({ spans }) => {
    // GIVEN a package offering an instrumentation, the shape a starter
    // contributes — the SDK wires a provider into whatever it registers
    let wired = false;
    const offered = {
      instrumentationName: "@btravstack/spec-instrumentation",
      instrumentationVersion: "0.0.0",
      enable: () => {},
      disable: () => {},
      setConfig: () => {},
      getConfig: () => ({}),
      setTracerProvider: () => {
        wired = true;
      },
      setMeterProvider: () => {},
    };
    const contributor = Module("Contributor")({
      provides: [
        Provider.member(Instrumentations)({ inject: {}, value: () => Promise.resolve(offered) }),
      ],
      exports: [Instrumentations],
    });

    // WHEN a graph composes both the contributor and the SDK
    const built = await Module.scoped(
      Module("Root")({
        imports: [contributor, batchedOtel(spans)],
        exports: [Tracer],
      }),
      (ctx) => OkAsync(ctx.get(Tracer)),
    );

    // THEN the SDK took the contribution and wired its tracer provider in —
    // nothing in the application named the instrumentation
    expect({ ok: built.isOk(), wired }).toEqual({ ok: true, wired: true });
  });
});
