# packages/observability

The observability package's public surface. The root `AGENTS.md` is the
authoritative spec for the kernel and the conventions; this file holds what
only matters when you are working under `packages/observability/`. Keep it in
sync with the code in the same commit, and with `README.md` — the doc-samples
gate compiles the README's unskipped `ts` fences, but nothing checks this file.

## What this is: the implementations, not the contracts

Logs, traces and metrics — all three ship. One package, because they share a
correlation id, a resource, a config slice and a flush-on-shutdown lifecycle;
splitting them would duplicate all four and the second half would depend on
the first.

**The ports are not here.** `Logger`, `Tracer` and `Meter`, and the service
types behind them, are declared in `@btravstack/core`; this package is where
they are _implemented_ — `createLogger` and the sinks for the first,
`otel()` for the other two. The split is the same one every port in this
stack makes, applied to the framework's own packages: a contract that other
framework packages depend on has to be reachable without installing an
implementation, and the kernel is the one package all of them already peer
on. It also let the tracing contracts stop naming OpenTelemetry — they are
narrowings of its shapes, so a real span, tracer and meter satisfy them
structurally and OTel's types stop at the `/otel` subpath.

So: to change what a logger _is_, edit `packages/core`. To change how one
_behaves_, edit here.

## Public surface

`Logger`, `Tracer`, `Meter` and their service types are `@btravstack/core`'s
(`packages/core/AGENTS.md`) and are not re-exported. What this package exports
is `src/index.ts`, `src/pino.ts` and `src/otel.ts`, each with its TSDoc;
`docs/reference/observability.md` is the reader's page, including the logger's
argument order and the six differences from NestJS's `Logger`.

## Specs

`diagnosticPolicy` implements the optional shared `DiagnosticPolicy` contract
declared in core. The same object is passed explicitly to logging, OTel and the
Temporal runtime installer; no process-global redaction toggle or new DI port
is introduced. Unknown messages and errors retain static identities, fields use
finite vocabularies, numeric bounds or the `"uuid"` rule, and reflection never
invokes getters. The `"uuid"` rule is a bare literal rather than a `{ kind }`
object because the other two rules are told apart by shape, not by a tag: a
string, an array and a `{ min, max }` record cannot be confused. It reuses the
correlation fields' UUID pattern and deliberately not their trace-ID one, so
an entity identifier field never admits a 32-hex value that is not a UUID.
Canonical `unitId`, `traceId` and `tenantId` pass through that same attributes
projection before custom sinks, JSON/Pino output and starter-owned unit/operation
spans. The production policy retains UUIDs and nonzero W3C trace IDs; rejected
required IDs become `[redacted]` and a rejected optional tenant is omitted.
`UnitSpanModule` uses the policy associated with its provided OTel tracer,
without adding a port or rewriting the runtime's original unit metadata.
Attribute layers preserve own enumerable descriptors until policy filtering,
so a rejected or accessor override masks an earlier value without evaluating it.
The default renderer remains backward compatible. `sensitiveDiagnostics` is an
explicit separate disclosure choice; log level does not select it.

`diagnostics.spec.ts` guards direct sinks, custom sinks, static identity,
bounded fields, `"uuid"` fields on attributes and causes, hostile reflection
and explicit sensitive debugging.
`docs-examples.test-d.ts` compiles policy construction and logger, sink, starter
and OTel composition under both the repository and consumer TypeScript versions.
The OTel policy protects starter-owned observations, not application-created
spans, SDK resource detectors or third-party instrumentation.
Unserialisable exception diagnostics use a static fallback, and span completion
always attempts to end the span. Deferred observer callbacks isolate and drop
their own failures because they run outside core's synchronous observer boundary.

What each spec file pins — the list, never a tally, since a count in prose is
stale the next time a case is added (#192):

- `logger.spec.ts` — the surface (one line per level, at its own severity),
  the level floor and `isEnabled`, the cause channel, `with` layering **and not
  mutating** (the defect a mutable `setContext` has, asserted rather than
  asserted about), a call's attribute winning over a child's, a throwing sink
  swallowed, no `unit` outside a unit, the ambient record inside one, and the
  tenant a runtime supplied.
- `json-sink.spec.ts` — the line shape and the trailing newline, an
  `Error`'s `message`/`stack`/`cause` chain surviving, a caller's attribute not
  rewriting `level`/`message`/`traceId`, bounded aggregate constituents, tagged
  identity without arbitrary payload fields, cycles through error members and
  causes, malformed aggregate member lists omitted without invoking accessors,
  indexed accessors skipped without losing siblings, and nested non-error payloads
  redacted without running serializers, BigInt reasons replaced without dropping
  sibling diagnostics, a circular cause, a BigInt
  attribute and a `toJSON` that refuses only under its own key each dropped and named in `unserialisable` while the rest of the
  line — the unit's ids included — survives, and the default stream being `process.stdout` (captured
  with a spy — read `mock.calls` **before** `mockRestore`, which clears them).
- `observability.spec.ts` — the level bound from the environment and
  filtering the graph's own logger, `ConfigInvalid` for a level outside the
  six, a pinned level beating the environment, and every `kernelEvents`
  mapping that is not the `default` arm — including `stoppedWaiting`, whose
  `afterMs` is omitted rather than written as `undefined` when a second signal
  rather than a deadline ended the wait.
- `observers.spec.ts` — what `observability()` contributes to `Observers`: a
  failed operation written as a line, a successful one written nowhere (that is
  what the metric is for), and the cause travelling with it.
- `otel.spec.ts` — the SDK half, behind the subpath: a span per unit flushed on
  the scope's close, a failed unit's span, an aborted one's and one whose
  fork failed to build marked as errors, an operation inside a unit parented on that unit's span and carrying
  its ids, and parented on it too when a sibling provider built first started
  it — or started and settled it inside its own sync factory — an unattributed span outside a unit, a duration recorded in
  seconds on seconds buckets, OTel's own meter handed back ready to count, and an instrumentation a starter contributed
  being registered.
- `pino.spec.ts` — fields pino can index, the `err` serialiser, and every
  level mapping onto pino's own numeric severity (`10`…`60`), so no level of
  ours silently collapses into another. Tagged payloads and aggregate members
  pass through the JSON sink's safe diagnostic renderer via a child logger's
  serializer, so choosing Pino does not change the redaction boundary. The
  child logger is pinned at `trace`, leaving the supplied logger's level
  untouched so `LOG_LEVEL` remains the only filter.

`test-fixtures.ts` carries a `Recorder` (the sink a spec asserts on), a
`Written` stream, `loggerAt(level)`, a `unitLogging` module forked through
`testRuntime`'s own `unit` option — the only code that genuinely runs
**inside** the kernel's ambient record, since a test body does not — and a
`tenantApp` whose
hand-rolled runtime opens a unit with a `tenantId`, which no shipped runtime
sets.

## Deferred, deliberately

- **Traces and metrics ship behind the `@btravstack/observability/otel`
  subpath**; `otel(options?)` and `UnitSpanModule` are `src/otel.ts`'s TSDoc
  and `docs/reference/observability.md`'s. What they decided: the `NodeSDK` is
  a **resourceful** provider whose `release` is `sdk.shutdown()`, which
  flushes, so the kernel's close-on-every-path is what gets spans out of a
  dying process and a lost flush becomes a `teardownError` and exit `2` rather
  than silence (pinned by `src/otel.spec.ts` with an hour-delayed batch
  processor: the span leaves only because release flushed it).
  **No config slice, deliberately**: the
  SDK reads the `OTEL_*` env conventions itself, and re-binding them through
  `Config` would be a second spelling of names operators already know. **One
  `otel()` per process**: the api's globals register once — the SDK's own
  contract, restated in the spec's teardown. The remote W3C **parent is
  deliberately not reconstructed**: `UnitMeta.traceId` carries the inbound
  trace id alone (never the caller's span id), so v1 correlates spans to logs
  by attribute rather than pretending to a parent-child edge it cannot prove.
  Inbound `traceparent` is honoured by `@btravstack/http-server` (over
  `x-request-id`) and `@btravstack/amqp-worker` (over `messageId`), trace-id field
  only; `@btravstack/temporal-worker` deliberately keeps the workflow/activity id as
  its correlation — see its own `AGENTS.md`.
- **A constraint that will not go away**: OTel _auto_-instrumentation
  (`@opentelemetry/auto-instrumentations-node/register`) must be preloaded
  before the instrumented libraries are imported, so it cannot be DI-provided.
  The package ships the graph-owned half only and `otel`'s TSDoc says so;
  the `--import` preload is the deployment's line. Do not try to
  wire auto-instrumentation into a provider.

  **That rule is about the PRELOAD, not about instrumentations generally.** An
  instrumentation that patches nothing — one whose `enable()` sets a helper the
  instrumented library reads per call — has no ordering requirement a provider
  cannot meet, and `otel()` registers those. Prisma 7's
  `@prisma/instrumentation` was the case that shaped this; no starter
  contributes one on Prisma 8.
  A package contributes one to `@btravstack/core`'s `Instrumentations` set port;
  `otel()` loads every contribution and hands it to the `NodeSDK`. The test is
  whether the instrumentation patches module loading, not whether it is OTel.

## Collecting a starter's instrumentation

`otel()` depends on `Instrumentations` and registers what it finds, so
composing a starter DECLARES what can be instrumented and composing `otel()`
is what turns it on. A graph without an SDK collects nothing, loads nothing,
and installs nothing.

Each contribution is a bare loader, `() => Promise<unknown>` — nothing here
reads a name, and a loaded instrumentation already carries OTel's own
`instrumentationName`. It is async and answers `undefined`
rather than failing, because the package supplying the instrumentation is an
OPTIONAL peer that a consumer may not have installed — the contributor logs the
skip, since it is the one that knows why.

`otel()` contributes a member of its own that loads nothing. That is what makes
`Instrumentations` a port the graph always has: a collector depending on a set
port NOTHING provides is an unmet dependency both at plan time and in `Needs`.
Guice's `newSetBinder` declares the empty set for the same reason.

## The two `Observers` members this package contributes

`Observers` is declared in `@btravstack/core`; the members that do something
with an operation are here, and they are the reason a starter holds no `Logger`,
`Meter` or `Tracer` of its own.

- **`observability()` contributes the LINE**, and only for a failure — the root
  `AGENTS.md`'s **Observability is a set port, never a flag** says why.
- **`otel()` contributes the SPAN and the INSTRUMENTS**:
  `component.name` as the span, `btravstack.<component>.operations` and
  `btravstack.<component>.duration` as the pair, both minted per component and
  cached **per meter**: an operation observed before `sdk.start()` — a
  starter's `Instrumentations` loader reading `Observers` — mints from the
  no-op meter, and an instrument cached by component alone stayed silent for
  the life of the process. The duration is in **seconds** on semconv's bucket boundaries —
  passed as `advice`, since the SDK's default buckets were drawn for
  milliseconds; the other semconv deviations are stated on the reference
  page. Names derived from the operation, so nothing had to become uniform to
  be shared.

**`otel()`'s member injects nothing, and that is load-bearing.** Depending on
`Tracer`/`Meter` is a dependency CYCLE — `OtelSdk` collects `Instrumentations`,
a starter's contribution may read `Observers`, and the member closes the loop
back onto the SDK. The examples' integration tests caught it as
`[di] dependency cycle among ports: OrderDatabase, HealthChecks, Instrumentations, …`.

So the member PARENTS an operation without injecting `UnitSpan` either:
`UnitSpanModule` files its span in a module-private `WeakMap` keyed by the
ambient record it was opened for, and the member reads `currentUnit()` per
operation and looks it up. An operation that starts before the span is
filed — a sibling provider di built first, since a module's providers at one
level construct in import order — opens its span later instead, back-dated
with `startTime` and ended at its own end time, so the edge does not depend on
the order an application lists its imports in. At the settle if the unit span
exists by then; otherwise a microtask later, which is sound because
`UnitSpanModule`'s only dependency is the PARENT's `Tracer`, so di builds it
in the fork's first level, in the one synchronous pass every earlier sibling
constructs in — a finisher called synchronously inside a sibling's factory
cannot outrun it. Unbound, the microtask opens the span with no unit parent
rather than never. Nothing is lost by opening late: the member
never makes an operation span active, so it parents nothing. That is an adapter reading the record (thesis #2's
legitimate reader), not a service riding it — the record itself is unchanged.
Making the unit span OTel's ACTIVE context was the alternative and cannot be
done from a provider: activating a context means wrapping the work in
`context.with(...)`, and a unit module only builds a service.
