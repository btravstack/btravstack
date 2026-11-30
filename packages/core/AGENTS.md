# packages/core

The kernel's internals, and the reasoning behind its public surface — the
surface itself is `docs/reference/core/`. The root `AGENTS.md` carries the
thesis and the conventions. The sections below are load-bearing: keep them in
sync with the code in the same commit.

## Public surface

- **`DiagnosticPolicy` is a structural contract, not a kernel policy.** Logging,
  tracing and Temporal adapters accept the same object explicitly. Core neither
  implements the disclosure rules nor moves failures between Result channels.
  The implementation and sensitive debugging contract live in observability.

- **`start(module, options?)`** — the gate (`StartGate<X, N>`) and its arms
  are `docs/reference/core/start.md`'s. A `Runtime` phantom carrying a
  `fork` module's needs through this marker was tried and reverted: every
  shipped runtime port fixes its `Runtime` argument at declaration
  (`class HttpRuntime extends RuntimePort<Runtime<never, HttpInfo>> {}`), so
  the phantom's arm was unreachable for every runtime the repository ships,
  and reaching it would have meant making every runtime port generic — a wall
  documented at `RuntimePort` below.

  **Why needs are checked first, and why in di's words.** The parameter used to
  be `Module<X, E, Scope | Env>`, so an unmet need was a plain assignability
  failure printing `Type 'HttpRouterPort' is not assignable to type 'Scope'` —
  an internal phantom a reader has never heard of — and when the port was
  missing from `exports` too, the arm that fired was `UNSATISFIED RUNTIME
  PORTS`, a correct diagnosis of the second mistake that reads as a wrong one
  of the first and steers the fix into `exports` when it belongs in `provides`.
  The id rather than the port type is what keeps a starter's own generic port
  readable: `AmqpHandlers` as a TYPE is its contract expanded, hundreds of
  characters truncated before a name is reached.
  `unknown` is the satisfied arm, and it has to be: intersecting `unknown`
  leaves the module type untouched, so a good call infers exactly as it
  would without the marker.

- **`traceIdOfTraceparent(header)`** — hoisted here for the same reason
  `releasedBy` was (#24's shape): it was duplicated verbatim in
  `@btravstack/http-server` and `@btravstack/amqp-worker`, and two copies of a
  parser is two places for the all-zero rule to be forgotten. Its semantics are
  `docs/reference/core/runtime.md`'s.

- **`dispatchUnit` / `withUnitRecord` and the unit types** (`unit-record.ts`)
  — hoisted for the same reason: `@btravstack/amqp-worker` and
  `@btravstack/temporal-worker` each carried the same middleware body, the same
  record wrapper and the same `UnitGate` word for word, and `AnyUnitModule` was
  declared again by every package taking a `unit` option. The symbol the two halves meet under stays private to
  the file, so no package can reach into the context it rides. Each worker
  keeps only its own entry shape (`handler | [handler, options]`, a function or
  a record of them) and its own seeded port. Its semantics are
  `docs/reference/core/runtime.md`'s; `unit-record.spec.ts` pins the forked
  record, the empty record with nothing bound, and the error settlement.

- **`releasedBy(signal, running)`** — its semantics are
  `docs/reference/core/runtime.md`'s; it races `running` against a private
  `whenAborted(signal)`. Hoisted here in #24, where it was duplicated verbatim
  in `@btravstack/temporal-worker` and
  `@btravstack/amqp-worker` with divergent TSDoc; it is runtime-author toolkit,
  which is why it sits beside the `Runtime` contract rather than in a shared
  internal. The losing branch's `Result` is **dropped** — once the deadline
  wins the kernel has moved on and nothing consumes the outcome. `whenAborted`
  stays private: `releasedBy` is the whole use case, and its already-aborted
  arm is load-bearing, since `addEventListener` on an aborted signal never
  fires and the race would hang.
- **`Serving.stopped`** — the channel a runtime says "nobody asked me to" on.
  Its semantics are `docs/reference/core/runtime.md`'s; what belongs here is
  why the kernel treats it the way it does. It is raced against `shutdown`
  and reaches `requestShutdown("runtimeStopped")` on both `Ok` and `Defect`;
  the result is then **dropped**: whichever route gets there first decides the reason, and
  `Promise.withResolvers`' `resolve` is idempotent, so a runtime that stopped
  after a signal cannot rewrite it. Optional, so no shipped runtime had to
  change and `testRuntime` still satisfies the contract. The obligation it
  puts on a runtime that DOES implement it is the one a test must guard:
  **withdraw after a stop the kernel asked for** — an arm that settles on the
  ordinary path races every clean shutdown. `start.spec.ts` → _"stops the
  application when the runtime says it has stopped serving"_, _"stops the
  application when the runtime's stopped channel defects"_ and _"does not
  report runtimeStopped when the runtime stopped because it was asked"_;
  `@btravstack/temporal-worker`'s `temporal-runtime.spec.ts` pins the same
  pair against a stub worker, since a real one cannot be made to fail without
  taking the shared Temporal server down. A stop before any shutdown request also marks
  `ExitReport.unexpectedRuntimeStop`. `runMain` maps that flag to exit `1`
  after crash/unclean precedence; an explicit `RunningApp.stop()` keeps exit
  `0`, even if the stopped channel settles during its teardown. The reason
  alone cannot distinguish those two paths.
- **`RuntimePort`** — its declaration, and why every runtime port shares one
  id, are `docs/reference/core/runtime.md`'s. `RuntimeOf<X>` /
  `RuntimeResolvesOf<X>` / `RuntimeInfoOf<X>` read a runtime's `Resolves` and
  `Info` back out of a module's exports (only
  `RuntimeInfoOf` is exported — the other two are the gate's internals);
  `RuntimeInstance` is the shared instance type
  (`InstanceType<PortClass<"Runtime">>`, internal too). The two helper types
  read `resolves`/`start` **structurally, field by field**, rather than
  through `RuntimeOf<X> extends Runtime<..., infer T>`: matching the whole
  alias forces a full structural comparison across every parameter at once,
  which is what broke — silently, for any `never`-Resolves runtime
  (`testRuntime`'s inferred `Info` as `never`) — the one time `Runtime`
  briefly carried a third, optional phantom parameter (see the note on
  `start`'s marker above for why that phantom is gone). The structural form
  survives the revert because it is the sturdier one regardless, not because
  `Runtime` is back to two parameters. Every
  runtime package ships its port and a starter behind its module sugar —
  `HttpRuntime`/`HttpModule`, `TemporalRuntime`/`TemporalModule`,
  `AmqpRuntime`/`AmqpModule` — and none of them
  has a `resolves` any more: each takes the application's router / activities /
  handlers as a **port its runtime provider depends on** through di — the
  starter's own fixed port (`OrpcRouterPort`, `TemporalActivitiesPort`,
  `AmqpHandlersPort`, one id each; the temporal and amqp ones typed per
  contract at the type level, the same generic-value move `RuntimePort`
  itself makes), which the application provides and never names — so their
  `Resolves` is `never` and `RuntimeHost.ctx` goes unread by every shipped
  runtime. The kernel keeps `Runtime.resolves`, `RuntimeHost`/`UnitHost`'s
  typed `ctx` and the
  `UNSATISFIED RUNTIME PORTS` arm as the general contract (`testRuntime` and a
  hand-rolled runtime still use it), but no starter does. A port's service
  type is fixed at declaration, which is why a runtime with application-specific
  needs could not ship its port — the reason the needs went, not a constraint
  to work around.

### Health checks

The `HealthChecks` list is **late-bound**: probes answer from `building`
onward, which is before the graph declaring the checks exists, so `start` fills
a holder once `Module.scoped` hands it a context. Until then `/healthz` reports
healthy with no components, which is the honest answer while building. The
surface is `docs/reference/core/probes.md` and `src/health.ts`.

`health-monitor.ts` creates a cache per application and per opted-in check.
`readiness: true` selects 1000 ms; `{ intervalMs }` selects a positive finite
interval. Invalid intervals report unhealthy without calling the dependency.
Expiry starts when the bounded report settles, so overlapping requests share
one in-flight evaluation and timeouts can be retried after expiry. `/healthz`
shares these caches and still evaluates every ordinary check on every request.
`runHealthChecks` itself remains uncached. No background timer needs teardown.
`readiness.spec.ts` guards recovery, rate bounds, concurrent probes and drain
races. The probe rechecks the lifecycle after awaiting dependencies: a healthy
answer must not revive a draining application. `RunningApp.ready()` remains
the synchronous lifecycle predicate, independent of dependency checks.

## Load-bearing runtime invariants (tests must guard these)

The nine from the design, each with the test that guards it, plus the ones that
came out of implementation. `invariants.spec.ts` carries the numbered nine 1:1
(the ones proved elsewhere are recorded there as comments pointing at the test
that proves them, rather than duplicated).

1. **Readiness goes false before the runtime stops accepting.**
   `invariants.spec.ts` → _"the drain flips readiness false before the runtime
   stops accepting"_ (end-to-end through the real `/readyz` endpoint — the
   ordering only means something if an orchestrator would see it), and
   `drain.spec.ts` → _"flips readiness false, waits preDrainDelayMs, then tells
   the runtime to stop accepting — in that order"_ (the same ordering inside
   `drainApp`).
2. **In-flight units complete when the drain has time for them.**
   `invariants.spec.ts` → _"2. in-flight units complete when the drain has time
   for them"_.
3. **Units still open at the deadline are counted as abandoned.**
   `invariants.spec.ts` → _"3. units still open at the deadline are counted as
   abandoned"_; the accounting itself in `drain.spec.ts` → _"counts a unit still
   open at the deadline as abandoned"_.

   **`abandoned` is "no longer AWAITED", never "did not finish", and the
   process may not end by itself.** The kernel aborts each unit's signal and
   stops waiting; it cannot cancel work, so the transport keeps running on its
   own clock and usually finishes — an abandoned AMQP delivery is acked a
   moment later, an abandoned Temporal activity completes. That same transport
   is what holds the event loop open, and `runMain` never calls
   `process.exit()` (thesis #4), so nothing here terminates the process.
   Under a **Kubernetes-initiated** shutdown that ends at
   `terminationGracePeriodSeconds` with SIGKILL, and exit `2` is what the
   REPORT says rather than what the orchestrator observes; **outside that
   lifecycle nothing kills it** and the process stays alive until the
   transport is done — the distinction matters for a test, a dev loop and an
   embedder, which is where a drain deadline is otherwise most often met.
   Forcing the transport shut was considered and declined: destroying an AMQP
   connection under an ack in flight loses that ack, which is worse than a
   SIGKILL the orchestrator was going to send anyway. Stated on the pages
   rather than fixed, which is the honest half of "the kernel stops waiting
   rather than cancelling".

4. **The unit `AbortSignal` fires at the drain deadline.**
   `invariants.spec.ts` → _"4. the unit AbortSignal fires at the drain
   deadline"_. The abort comes from `registry.abortAll()`, not from the runtime
   honouring `Serving.drain(signal)` — `@btravstack/testing`'s `testRuntime`
   deliberately ignores that signal, which is what makes it a test of the
   kernel. **The same signal is on the ambient record**, so a runtime whose
   work callback is a library's `next()` still reaches it:
   `units.spec.ts` → _"carries the work's own AbortSignal on the ambient
   record"_ asserts identity (`record.signal === the parameter`) and the abort
   together, and `@btravstack/temporal-worker`'s and `@btravstack/amqp-worker`'s own
   _"hands the activity/handler the unit's own AbortSignal, through the ambient
   record"_ prove it end to end through a real transport.
5. **The application scope closes on every path.**
   `invariants.spec.ts` → _"5. the application scope closes on a startup
   failure"_; `start.spec.ts` → _"closes the application scope on a clean
   stop"_.
6. **A second signal skips the drain.**
   `start.spec.ts` → _"drains on SIGTERM and skips the drain on a second
   signal"_ (real handlers, and it asserts the exit does not wait out the
   timeouts).
7. **Teardown errors are collected and never mask the exit reason.**
   `invariants.spec.ts` → _"7. teardown errors are collected without masking the
   exit reason"_; `start.spec.ts` → _"surfaces a failing release in the exit
   report's teardown errors"_.
8. **`start` never throws and never calls `process.exit`.**
   `invariants.spec.ts` → _"8. start neither throws nor calls process.exit"_;
   `run-main.spec.ts` → _"never calls process.exit"_.
9. **Signal listeners are removed on exit, so a second `start` in the same
   process is clean.** `start.spec.ts` → _"drains on SIGTERM and skips the drain
   on a second signal"_ (SIGTERM/SIGINT back to baseline) and _"skips the drain
   and marks itself unready on an uncaught exception"_
   (uncaughtException/unhandledRejection). The third route — a probe **bind
   failure**, which neither reaches — is `invariants.spec.ts` → _"a bind failure
   stops the graph being built and still disposes the handlers"_, which asserts
   the rise as well as the fall (a `start` that never installed a handler would
   satisfy "back to baseline" on its own).

Beyond the nine:

- **Every phase has a deadline, and the two that did not were where a shutdown
  wedged.** `stopTimeoutMs` bounds `stopping` — `Serving.stop` **and** di's
  finalisers, which is why the race sits on `Module.scoped` rather than inside
  `finish`, whose `.map` returns before a single `release` has run — and a
  crash or a **second** signal before `serving` abandons the build. Both report
  `ExitReport.abandonedAt` with a `stoppedWaiting` event, and `runMain` reads
  the field as exit `2`. Guarded by `start.spec.ts` → _"reports a stop whose
  finalisers outlive stopTimeoutMs, instead of never reporting"_, _"cuts the
  stop wait short on a second signal, naming no deadline"_, _"reports an
  uncaught exception raised while the graph is still building"_ and _"gives up
  on a build a second signal has given up on"_ — all four hang forever against
  the pre-fix kernel, which is the reported symptom rather than a wrong value.
  Two things are load-bearing in the implementation: the deadline arm's guard
  is `lifecycleSettled`, set when `Module.scoped` settles and **not** when
  `serving.stop()` returns (the gap between them is the whole bug), and
  `clock.sleep` RESOLVES on abort, so reading the signal instead of the flag
  reported a timeout on every clean stop. A FIRST signal mid-build stays
  buffered — invariant "spends only what is left of preDrainDelayMs" depends on
  it. A `stop()` mid-build is not a signal and has no second one to follow it,
  so it arms the stop deadline against the BUILD: past `stopTimeoutMs` the
  build is abandoned with `reason: "runtimeStopped"` (`start.spec.ts` → _"gives
  a build the stop deadline once stop() was asked for mid-build"_). The guard
  reads the signal there, deliberately: that sleep resolves early only when the
  lifecycle settled or a second signal already abandoned the build.

- **A deadline holds the event loop open while it is armed.** `systemClock`'s
  timers are unref'd so a sleep never outlives a clean exit, which also means
  a deadline racing work that holds no handle of its own never fired: a
  `release` awaiting a promise nobody resolves let the loop empty, and Node
  exited `13` with no `stoppedWaiting`, no `exited` and no report. `heldOpen`
  (`clock.ts`) wraps the drain, the stop deadline and the mid-build one in a
  ref'd interval cleared when the wait settles (`clock.spec.ts` → _"holds the
  event loop open for exactly as long as the wait lasts"_). The clock itself
  stays unref'd: it is public, and an application's own sleep must not start
  holding a process open. An abandoned build stays abandoned if acquisition later completes:
  `serve` skips runtime startup and lets the application scope close. If
  `runtime.start` was already pending, its eventual `Serving` is stopped
  directly, without publishing information or observing its stopped channel.
  The registry is aborted again before that stop, since the pending start can
  open units after abandonment's first abort. `start.spec.ts` guards both late
  acquisition paths and aborting late units before stopping the late runtime.

  **`stopping` lasts until the finalisers do, on the serving path and the
  startup-failure path alike.** `disposeAll` — the signal handlers, the move to
  `exited` — runs once `Module.scoped` settles or the deadline gives up, never
  when `Serving.stop` returns: before, a second signal during a blocked
  `release` reached no handler and the phase already read `exited` while
  `exited` was pending. And a failure inside `use` (a runtime refusing to
  start, a defect — including a synchronous throw from `runtime.start` or
  `unitSubstitutes`, which is why `serve` is entered through
  `OkAsync(ctx).flatMap(serve)` rather than handed to di directly) is tapped
  there, before di runs a single finaliser —
  `leaveFailed` emits `startFailed`, moves to `stopping`, and arms the deadline
  with the failure itself, so an abandoned startup cleanup still settles
  `exited` with the startup error and adds a `stoppedWaiting` event rather
  than inventing an `ExitReport`. Guarded by `start.spec.ts` → _"keeps its
  signal handlers and the stopping phase while a finaliser is still
  running"_, _"bounds the cleanup of a runtime that refused to start by
  stopTimeoutMs"_ (both hang against the pre-fix kernel, and both synchronise
  on a barrier the `release` resolves on entry, never on a timer tick),
  _"releases the graph of a runtime that refused to start, naming no
  deadline"_ and _"bounds the cleanup of a runtime whose start throws instead
  of answering"_.

  **`exited` is the last event, and the `emit` latch is what makes it so.**
  The deadline stops waiting rather than cancelling, so the losing
  `Module.scoped` branch still settles after the report: a finaliser that
  rejects late reaches `onTeardownError`, and the outer `tapFailure` runs
  `leaveFailed` again on a phase that already reads `exited`. Guarding each
  site would be one guard per emitter, so `emit` drops everything once the
  `exited` event has gone out; a late teardown failure still lands in
  `ExitReport.teardownErrors`, which aliases the live array. Guarded by
  _"emits nothing once exited, when a release it stopped waiting for fails
  late"_ and _"keeps a teardown failure that lands after the report on the
  report, not the event stream"_.

  **A crash during `stopping` still reports as one.** The uncaught handler
  now outlives `finish`, so a crash can land after the reason is decided, and
  `requestShutdown` cannot rewrite it: `crashed` overrides the reason in
  `reportOf`, and a crash during a refused start's cleanup abandons it as the
  build it was (`startupFailing`, set where the failure is tapped) — so it
  stays exit `70` rather than the `0` the suppressed Node exit would leave.
  The report is built when `Module.scoped` settles (or the deadline gives up),
  never when `Serving.stop` returns, so `uptimeMs` counts the finalisers.
  Guarded by _"reports an uncaught exception raised while a finaliser runs as
  uncaught"_, _"gives up on a refused start's cleanup when something crashes
  during it"_ and _"counts the finalisers in the uptime it reports"_. A
  `unit` fork's `onTeardownError` writes to `sink`, past the `exited` latch: a
  unit a stop or a drain deadline stopped waiting for can close after the
  report, and that event is its only channel (`unit-module.spec.ts` → _"still
  reports a unit teardown that fails after the application has exited"_).

  **A construction failure — an `Err` or a defect — arms the same deadline**:
  di's `onConstructionFailure` hook hands the failure to the kernel before it
  releases what it acquired. A wedged release therefore settles `exited` with
  the original failure and emits `stoppedWaiting`; a finite release still
  finishes before the error is reported. Guarded by _"bounds cleanup after a
  provider fails during construction"_ and _"preserves a construction error
  when acquired resources release in time"_.

- **Lifecycle readiness is a one-way latch.** Dependency checks may recover;
  the lifecycle, forced false by the drain or an uncaught exception, never resets. `invariants.spec.ts` → _"readiness never returns to
  200 once forced false"_. The `forcedUnready` term of `ready()` is load-bearing
  on **exactly one** path — see Internal design — and is guarded solely by _"an
  uncaught exception forces readiness false while the phase is still serving"_.
- **The exit code for `"uncaught"` outranks abandoned work.**
  `run-main.spec.ts` → _"lets an uncaught reason outrank abandoned work"_ and
  _"exits 70 when an uncaught exception stopped the application"_.
- **`DrainReport.completed` can never go negative.** It is a delta of a
  monotonic counter, not `inFlightAtStart - abandoned`. `drain.spec.ts` → _"does
  not let a unit that starts after inFlightAtStart is sampled drive completed
  negative"_.
- **The drain cannot deadlock past its deadline on a compliant runtime.** The
  timeout races the runtime having stopped _and_ the registry going idle; it is
  never awaited on its own. `drain.spec.ts` → _"cuts the current wait short when
  skip is aborted mid-drain"_ and _"resolves both sleeps immediately when skip
  is already aborted"_.
- **A unit is counted closed on every exit path, including a throw.**
  `units.spec.ts` → _"decrements even when the work throws"_.
- **A unit's signal aborts once the unit settles, so work outliving it is
  told to stop.** A runtime may settle a unit while work it started runs on —
  `@btravstack/http-server` settles on the response's `'close'` and dispatches
  `handle` un-awaited, so a disconnected client used to leave that work
  orphaned: out of `open`, uncounted by the drain, never aborted. The abort
  sits in `registry.run`'s `finally`, with an `AbortError` reading `"The unit
  has settled"`; four things ride that placement. It comes after
  `open.delete`, so `abandoned` still means "open at the deadline" and nothing
  else. It comes after the fork's teardown — `start.ts`'s wrapper awaits
  `closing` inside the work — so `UnitSpanModule`'s `onStop`, which marks a
  span errored on `signal.aborted`, still sees only the kernel's own aborts.
  It comes BEFORE `settleIfIdle`, so a unit an abort listener opens
  synchronously is in `open` when idleness is decided, rather than opening
  after a drain's `awaitIdle` already resolved and being reported abandoned
  with budget left. And a unit `abortAll` already aborted keeps that reason,
  since a second `abort()` is a no-op. `units.spec.ts` → _"aborts a unit's signal once
  its work settles, so work outliving it is told to stop"_, _"keeps the
  deadline's reason on a unit aborted before it settled"_ and _"stays busy
  for a unit opened by a settled unit's abort listener"_; _"aborts every open
  unit on abortAll"_ reads its flags before the units settle, or the settle
  abort would satisfy it against an `abortAll` that did nothing.
  `@btravstack/http-server`'s _"aborts the handler's signal when its client
  disconnects"_ proves it through a real socket.
- **The ambient record does not leak between concurrent units.**
  `units.spec.ts` → _"does not leak between concurrent units"_.
- **The record's `signal` IS the work's own, not a copy.** One
  `AbortController` per unit: `registry.run` hands `controller.signal` to
  `work` and puts that same object on the `UnitRecord`, so `abortAll` — and
  therefore `drainApp`'s deadline — is observable from both routes at once. A
  second controller mirrored onto the record would drift on exactly the path
  that matters. `units.spec.ts` → _"carries the work's own AbortSignal on the
  ambient record"_.
- **The phase tracker is monotonic.** `phase.spec.ts` → _"refuses to move
  backwards and reports nothing"_ and _"treats re-entering the same phase as a
  no-op"_.
- **A throwing event sink cannot take the process down mid-shutdown.**
  `events.spec.ts` → _"swallows a throwing sink"_. `safeSink` is what
  guarantees it, and it stays load-bearing even though the sink most
  applications now pass — `@btravstack/observability`'s `kernelEvents(logger)`
  — cannot throw on its own account, since `createLogger` swallows a broken
  destination for the same reason one layer down. The kernel takes no logger
  dependency and must not grow one: `onEvent` is the seam, and that package
  is a consumer of it like any other.
- **A construction failure keeps the module's own error type.** `start.spec.ts`
  → _"reports a construction failure without wrapping the module's own error"_.
- **`probePort()` can never hang.** The deferred is settled on every route out
  of the bind attempt — bound, disabled, failed. `invariants.spec.ts` → _"a bind
  failure stops the graph being built and still disposes the handlers"_ asserts
  the failure route resolves `undefined`; every `probes: { port: 0 }` test
  asserts the success route.
- **The probe socket is closed at both dispose sites.** `invariants.spec.ts` →
  _"both dispose sites close the probe socket"_.
- **The probe server is reachable from off the loopback interface.**
  `invariants.spec.ts` → _"binds 0.0.0.0:9000 when no probe port or host is
  given"_, which fetches `/livez` through one of the machine's OWN non-loopback
  addresses rather than through `127.0.0.1` — the closest a test gets to a pod
  IP, and the only thing that tells a wildcard bind apart from a loopback one
  from outside the process. A loopback default passes every other probe test in
  the suite, which is how the original could ship against a deploy guide whose
  `httpGet` probes could never have worked. `probes.spec.ts` → _"binds the
  interface it was given, rather than loopback"_ pins the argument itself, and
  `config.spec.ts` → _"binds the probe interface from PROBE_HOST, and reports a
  bind it cannot make"_ pins the environment route against an address RFC 5737
  reserves.
- **`/healthz` answers whatever the checks do — a buggy check can neither hang
  the endpoint nor take the application down.** A check whose `AsyncResult`
  defects, and one that throws synchronously instead of answering, are both
  recovered into an unhealthy component line inside `runHealthChecks` — each
  check is started inside the pipeline, so the throw lands in a combinator's
  net rather than escaping the probe server's request listener into the
  kernel's own `uncaughtException` handler, and the defect never reaches the
  dropped `void args.health()` in `probes.ts`, which would otherwise leave the
  response unwritten. `health.spec.ts` → _"reports a component whose check
  defects as unhealthy, instead of losing the report"_ and _"contains a check
  that throws synchronously, instead of letting it escape the fold"_.
- **No `Result` is produced and left unexamined — with audited categories of
  exceptions, each carrying its reason inline.** `AsyncResult<T, never>` empties
  the **error** channel only; a `Defect` can still be there, and a `Serving`
  written by a third party is where one comes from. `drain.spec.ts`'s four
  _"propagates a Defect from …"_ tests guard the drain;
  `start.spec.ts` guards the stopped channel's Defect through to shutdown;
  `packages/testing/src/boot-fixture.spec.ts` → _"fails the test on a shutdown
  defect, and only on a defect"_ the fixture. These
  exceptions are `start.ts`'s `void server.close()` (our own `fromSafePromise`
  over `server.close(cb)`, so no third-party code can defect inside it — and it
  must not be awaited: the socket is `unref`'d and `close` waits out live
  keep-alive connections, which would delay or strand the exit report),
  `drain.ts`'s losing race branch (once the timeout has decided the report,
  `exited` has settled and a late defect has no consumer left), and
  `probes.ts`'s response-writing health and readiness evaluations
  (`runHealthChecks` recovers every failure and defect into the report, so the
  `.map` writing the response always runs — see the `/healthz` invariant above), and
  `start.ts`'s mid-build stop deadline (our own `clock.sleep`, whose only
  consumer is the `tap` that abandons the build). None can
  float: an `AsyncResult` never rejects. `unthrown/no-unhandled-result` cannot
  catch this class — it is deliberately syntactic, and an `await` inside a
  larger expression is not a bare expression statement — so review is the only
  guard.
- **`runtimeInfo()` can never hang either.** Resolved with `Serving.info` the
  moment the runtime is serving, and with `undefined` by the single `tapFailure`
  on `exited` for every route that never gets there. `start.spec.ts` →
  _"hands back what a serving runtime published about itself"_, _"resolves
  undefined for a runtime that publishes nothing"_, _"stays pending until the
  runtime is serving"_ and _"resolves undefined when the runtime never serves,
  so a caller cannot hang"_.

- **A bad environment is a modeled startup `Err`, exit `78`, and the kernel
  binds its own variables the same way.** The binding itself — field
  semantics, `Config.object`, `Config.provider` reading `Env` — is
  `@btravstack/config`'s own spec's business; the kernel's `config.spec.ts`
  guards only how the kernel reports it: `Config.provider` through `start`
  (_"fails startup with ConfigInvalid, naming the port and the variables"_ —
  the `configured` fixture's `Settings` port, bound from `StartOptions.env`
  next to an in-memory runtime; _"exits 78 under runMain"_) and the kernel's
  own variables
  (_"binds the probe server from the environment when no option is given"_
  with `PROBE_PORT=0`, _"exits 78 when PROBE_PORT is not a port"_, _"reports
  every variable the kernel itself could not read, in one failure"_ — the
  `RuntimeStartFailed`-for-`"kernel"`-carrying-`ConfigInvalid` shape `runMain`
  reads the `78` off — and _"binds the drain timings from the environment when
  nothing pins them"_, which reads the two sleeps off a stub clock rather than
  off wall time). `start.spec.ts` → _"reaches the exited phase when the
  runtime refuses to start"_ pins the `startFailed` event's place in the
  sequence (`building`, `startFailed`, `stopping`, `exited`).

Type-level invariants live in `start.test-d.ts` and are checked by
`pnpm typecheck`:

- **The module must export a runtime, and that runtime's declared `resolves` are
  checked against the module's exports at the `start` call site** (the phantom
  marker `StartGate<X, N>`, intersected onto `module`). A composition
  with no port declared over `RuntimePort` among its exports fails to match
  `NO RUNTIME — …`; a port the module does not export fails to match
  `UNSATISFIED RUNTIME PORTS — …`; a module whose own needs are unprovided
  fails to match `{ "UNSATISFIED DEPENDENCIES — nothing provides": <the port's
  id> }`, which is checked before either.
  Each arm's diagnostic is pinned by an `expectTypeOf<StartGate<…>>` in
  `start.test-d.ts` — `@ts-expect-error` accepts any error, so the sentence a
  reader is shown is asserted there or nowhere.
  `InstanceType<never>` is `never`, so a runtime resolving nothing works against any
  module. What the runtime resolves and its `Info` are not type parameters of
  `start`: they are read off `X` (`RuntimeResolvesOf<X>`, `RuntimeInfoOf<X>` — `ServiceOf` of
  `Extract<X, RuntimeInstance>`, all in `runtime.ts`; only `RuntimeInfoOf` is
  exported from the package, the rest are the gate's internals), which is what
  lets `RunningApp<E, RuntimeInfoOf<X>>` type `runtimeInfo()` from the module
  alone.
- **The gate is bypassable, deliberately — by a cast.** `start(M as never)`
  typechecks (verified), which is the ordinary TypeScript escape rather than
  anything this gate offers: the gate exists to catch the accident, not to be
  unforgeable. It used to be forgeable a second way — spelling the phantom rest
  arguments out by hand — and that went with the rest tuple; di's
  `UNSATISFIED DEPENDENCIES` gate has since made the same move
  (`DependencyGate`, issue #93), so the cast is the one escape either gate
  leaves. Nothing asserts the cast, because
  a cast defeats every gate and asserting it would pin TypeScript, not this.

## Internal design (don't break these)

`packages/core/src/` is one concept per file.

- **`Env` is provided by wrapping, not seeding.** `start` wraps the module in a
  `Kernel` module that imports it beside an `Environment` module providing
  `Env` from `StartOptions.env`, and re-exports it (`src/start.ts`) — unless
  the module (or a module it imports, recursively: `providesEnv`) already
  provides `Env` itself, in which case the wrap imports the module alone, so an
  application supplying its own environment provider is not handed a second
  `Env` and di's duplicate-provider gate does not fire — and hands THAT to
  `Module.scoped`: di lets a module re-export an imported module, so `X` stays
  exactly what the caller composed, and `Env` reaches every provider — and
  every unit fork, since the built context holds all services, not only the
  exports — through the ordinary graph. The cast to `Module<X, E, Scope>`
  restates what `StartGate` proved at the call site: `N` owes nothing beyond
  `Scope | Env | Clock | IdGenerator`, the wrap discharges `Env` and
  `Module.scoped`'s seed the other two. `Port("Env")` is declared once,
  in `@btravstack/config`.

- **`Clock` and `IdGenerator` are provided by seeding, not wrapping.** `start`
  hands `Module.scoped` a `seed` of `[Clock, options.clock ?? systemClock]` and
  `[IdGenerator, options.ids ?? systemIds]` — di's own seed, the one
  `Module.forkScope` takes for a unit — so the value the drain times itself
  with is the very one every provider and every unit fork injects, and
  `StartGate` subtracts both ports beside `Scope` and `Env`. Unlike `Env`, a
  module providing either itself is refused rather than deferred to: di lets a
  provider silently replace a seeded key, so the drain would read one clock
  and the application another. The refusal is decided synchronously in
  `start`, beside `providesEnv` and with the same recursive walk, so a module
  importing a provider is refused too; `exited` answers it as a defect naming
  `start()`'s `clock` or `ids` option, and no provider is constructed first
  (`start.spec.ts` → _"refuses a root that provides Clock itself, naming
  start()'s clock option"_, its `IdGenerator` and imported-module twins, and
  _"refuses a root providing Clock before constructing any provider"_).

- **The kernel's own variables are read in ONE pass**, by `readKernelConfig`:
  `PROBE_PORT`, `PROBE_HOST`, `PRE_DRAIN_DELAY_MS`, `DRAIN_TIMEOUT_MS` and
  `STOP_TIMEOUT_MS` through the same
  `Config.object` + `Config.pinned` the public API ships — not a private
  parser, so there is one definition of what a port is and one of what a whole
  number is, and a deployment that got two of them wrong is told both at once.
  `KernelConfig` is DERIVED from `KERNEL_DEFAULTS` rather than restated
  beside it, conditional on each default's own type, because `validate`'s
  result is cast to it and a field added to one and forgotten in the other
  would be silent.
  Each `StartOptions` field pins its own variable; `probes: false` pins both
  probe defaults and so reads neither, which is why every kernel spec that does
  not test probes passes `probes: false` (an unset `probes` in a test would
  try to bind 9000). A spec that DOES test probes pins
  `host: "127.0.0.1"`: the shipped default is the wildcard, and a suite has no
  business listening on every interface of the machine running it.

  The failure is wrapped in `RuntimeStartFailed({ runtime: "kernel", cause:
  ConfigInvalid })` rather than widening `exited`'s error union for every
  caller; `runMain`'s `isConfig` reads through that one level. The timings fall
  back to their defaults when the read fails, which changes nothing observable:
  the same failure is what `exited` reports, and no drain happens after it.

- **`startFailed` is emitted from the probe bind's `tapFailure` and from
  `leaveFailed`** — which runs inside `use` (ahead of the finalisers), in di's
  `onConstructionFailure` hook (also ahead of finalisers), and after
  `Module.scoped` as a fallback —
  because a failed probe bind short-circuits the `flatMap` that would
  otherwise reach the others; the cause is
  `failure.tag === "Err" ? failure.error : failure.cause`, the `FailureView`
  unthrown hands a `tapFailure` callback. `leaveFailed` emits only while the
  phase is `building` or `starting`, which is also what keeps its two call
  sites from emitting twice: a `serving.stop()` or a `serving.drain()` that
  defects reaches it once the application has served, and that is a shutdown
  failure the exit report owns, not a startup one
  (`start.spec.ts` → _"does not report a shutdown defect as startFailed"_ and
  _"stops a runtime whose drain defects, and names no startup failure"_).

- **A defecting `Serving.drain` is still a shutdown.** `finish` recovers the
  drain's defect long enough to abort the open units and call `serving.stop()`,
  then hands the defect back to `exited`. Without that the `flatMap` behind the
  drain was skipped, so the runtime was never stopped and units opened before
  the signal ran on unsignalled (the same spec).

- **`Config.object`'s `~standard.validate` is synchronous and never throws.**
  It walks every field, so an operator sees every fault at once; a field whose
  `parse` defects **or throws outright** (both are a bug in the field) is
  folded into an issue against its variable rather than thrown through a
  validation that promised issues. The throwing half needed
  `fromThrowable` around the call — without it the throw escaped, and `start`
  calls `validate` directly for the kernel's own fields, so it landed as a
  defect and exit `70` where thesis #4 says a bad environment is a modeled
  `Err`.
  `Config.provider` still awaits `validate` (`fromSafePromise` over an `async`
  wrapper) because a third-party Standard Schema may be async — and may throw,
  which the wrapper turns into the defect it is.

- **The needs check is a phantom marker intersected onto `module`, not a
  trailing rest tuple.** The marker is `StartGate<X, N>` (`src/start.ts`), and
  its arms run in order: `UNSATISFIED DEPENDENCIES` on `N` first, then
  `NO RUNTIME`, then `UNSATISFIED RUNTIME PORTS` on `RuntimeResolvesOf<X>` —
  the last checked against the module's exports alone, never a fork's: a port
  a `fork` module provides exists only in the `Context` `fork` hands back, and `RuntimeHost.ctx`
  is the application context, so a runtime naming it in `resolves` would
  type-check into a startup defect (`start.test-d.ts`'s `SpanApp` pins the
  rejection).
  A rest tuple was the earlier spelling, on the grounds that a conditional type
  in an inference-bearing position can defer that parameter's inference and
  collapse `X` or `E` to `unknown`. It bought that safety at the cost of the
  diagnostic: a missing rest argument is an **arity** error, and an arity error
  never prints a type, so `NO RUNTIME` never reached a reader and tsc's related
  info pointed at the wrong fix ("an argument for 'options' was not provided").
  Measured: `X` still infers from `Module<X, …>` with the marker alongside, so
  the intersection costs nothing the tuple was protecting. di's own gate on
  the entry points made the same move afterwards (`DependencyGate`, issue
  #93), so the two gates are the same shape again — di's marker is an object
  ending on the missing ports where this one is a fixed sentence, which is
  each gate saying the thing it has to say.

- **The runtime is resolved from the built graph, through the one generic
  port.** `RuntimePort` is `Port("Runtime")` left generic (its construct
  signature is `new <Service>()`), so it is never itself in `X`; every runtime
  package — or application — declares a concrete port over it, and they all
  share the id `"Runtime"`. Inside `start`'s `use` callback the kernel does
  `ctx.get(RuntimePort)` through a cast, because the gate has already proven at
  the call site that a port with that id is exported, and the checker cannot
  see that proof in a body where `X` is unresolved. `runtimeName` is filled in
  there, which is why the `serving` event's `runtime` field is a `let` rather
  than read off an option. `Port("Runtime")` is called exactly once, in
  `runtime.ts`, so di's duplicate-id warning never fires however many packages
  subclass it.

- **`Context<in R>`'s contravariance is what makes the check free.** An
  application context whose exports cover what the runtime resolves is assignable to
  `Context<InstanceType<Resolves>>` with no work. The
  `ctx as unknown as Context<InstanceType<Resolves>>` inside `start`'s `use`
  callback (`Resolves` being `RuntimeResolvesOf<X>`, `src/start.ts`) is needed
  only because `StartGate` proves at the **call site** that the module's
  exports cover what the runtime resolves, and that proof is not visible to the
  checker inside a body where `X` is still an unresolved type parameter.
  `@btravstack/testing`'s `bootFixture` has the same problem
  and solves it the same way — by forwarding through a signature with the
  phantom marker already discharged.

- **`finish` skips the drain for every reason but `"signal"` — and aborts the
  registry on exactly those paths.**
  `reason === "signal" ? runDrain(serving) : OkAsync(undefined)`, preceded by
  `if (reason !== "signal") registry.abortAll()`. `runtimeStopped` is a
  deliberate stop with nothing to wait for; `"uncaught"` is deliberately
  harsher — after an uncaught throw the process state may be corrupt, so
  draining risks completing in-flight work **wrongly**, and half-finished
  correct work beats confidently-wrong finished work. Both leave
  `ExitReport.drain` `undefined`, which is what `runMain`'s
  `report.drain?.abandoned ?? 0` reads.
  The `abortAll` is what makes that rationale true rather than merely stated:
  skipping the drain is a decision not to **wait** for in-flight work, not a
  decision to leave it running unsignalled — which would let it go on
  completing against the very corrupted state the skip exists to avoid.
  `drainApp` aborts what is still open at its deadline; these paths have no
  deadline, so they abort at once. It also stops a unit holding a ref'd socket
  from keeping the event loop alive after the report, since `runMain` never
  calls `process.exit()`.

- **The `teardownErrors` aliasing is load-bearing.** The array put on the
  `ExitReport` is the **same mutable array** `onTeardownError` pushes into. On
  the ordinary path the report is built once the scope has closed, but on the
  abandoned-stop path the close is still running, so a finaliser that fails
  late lands in the array after a reader has the report — and the `exited`
  latch keeps it off the event stream, so the array is its only channel. A
  defensive copy anywhere on that path would silently drop it.

- **`ready()` is `phase === "serving" && !forcedUnready`, and the two terms do
  not contribute equally.** On the drain path the phase term alone answers
  false — `runDrain` advances the tracker to `"draining"` synchronously before
  `drainApp` calls `onUnready`. The latch is load-bearing on exactly one path:
  the uncaught one, where the handler flips it while the phase is still
  `"serving"` because the tracker only moves a tick later. Deleting
  `!forcedUnready` is invisible to every drain test and is caught by exactly one
  assertion (named above). This is also why `ready()` is on `RunningApp` at all.

- **`runtimeInfo`'s deferred is settled exactly where `probePort`'s is.**
  `runtimePublished` takes `Serving.info` the moment the runtime is serving, and
  `undefined` from the probe bind failure's `tapFailure`, which also settles
  `probeBound`, and from `leaveFailed` (construction failure, a runtime
  refusing to start, a defect). A `Promise.withResolvers`
  `resolve` is idempotent — a second call is a no-op, which is what the
  hand-rolled `createDeferred` needed a `settled` flag for — so a runtime that
  did serve and then failed later keeps what it published. One mechanism, two
  deferreds, no third shape.

- **The probe server binds before the graph is built.** `/livez` therefore
  answers while construction is still running, which is why there is no separate
  startup probe. A bind failure is a startup failure of its own: its
  `tapFailure` runs the same cleanup as `Module.scoped`'s, because a failed
  `probesStarted` short-circuits the `flatMap` that would otherwise reach it.
  It binds `PROBE_HOST` — `0.0.0.0` by default, which is `HOST`'s own default
  for `HOST`'s own reason: a kubelet `httpGet` probe connects over the pod IP,
  so the loopback-only bind this used to hardcode could not answer the probe
  shape the deploy guide itself showed. It `unref`s the server.

- **`skipDrain` is one `AbortController` shared by both drain sleeps.** A second
  signal aborts it, cutting short whichever sleep is pending; the uncaught
  handler aborts it too. `deadline` is a **separate** controller — the one handed
  to `Serving.drain` — and is aborted the instant the race settles, on either
  branch, so a runtime that treats it as its own cue to return is always
  released.

- **`awaitIdle()` is sequenced behind the runtime's `drain`, never sampled
  alongside it.** Beat 3 is
  `drainStopped.flatMap(() => args.registry.awaitIdle())` raced against the
  timeout — not `allAsync([drainStopped, awaitIdle()])`. `awaitIdle` answers
  about the registry at the instant it is **called**, returning `OkAsync()`
  outright when nothing is open, so calling it in the same tick the runtime was
  told to stop accepting lets a unit that opens while `drain` is still resolving
  go unwaited, then be aborted and reported `abandoned` with the entire budget
  unspent. That window is wide for any runtime whose `drain` is a real wait — an
  HTTP server closing out keep-alive connections is the motivating one — and
  invisible to `@btravstack/testing`'s `testRuntime`, whose `drain` resolves
  synchronously. Guarded by
  `drain.spec.ts` → _"waits for a unit that opens while the runtime is still
  stopping accepting"_.

- **The pre-drain delay is charged from when the shutdown was REQUESTED.**
  `Math.max(0, preDrainDelayMs - sinceShutdownRequested())`, stamped by
  `requestShutdown` at the first request — the one `shutdownRequestedAt`
  keeps. A
  signal landing mid-build is buffered, since nothing observes
  `shutdown.promise` until `runtime.start` has resolved, so paying the delay in
  full afterwards charges twice for a window the build already spent. Both
  together can exceed `terminationGracePeriodSeconds` and turn a graceful exit
  into a SIGKILL. Guarded by `start.spec.ts` → _"spends only what is left of
  preDrainDelayMs when the signal predates serving"_.

- **`startProbeServer` catches `listen`'s synchronous throw.** node validates
  the port itself and throws `ERR_SOCKET_BAD_PORT` — for a non-integer and for
  anything outside 0..65535 — rather than emitting `'error'`. Uncaught, that
  throw escapes the `new Promise` executor and reaches the caller as a
  **Defect**, bypassing the `AsyncResult<ProbeServer, RuntimeStartFailed>` the
  function declares and exiting `70` where a modeled startup failure exits `1`.
  `probes: { port: Number(process.env.PROBE_PORT) }` is how it arrives.

- **A bound server keeps an `'error'` listener for life.** `onBindError` is
  removed on success — it could only resolve an already-settled deferred — but
  it is **replaced**, not merely deleted. `net.Server` still emits `'error'`
  after listening (an accept failure such as `EMFILE`), and an unhandled
  `'error'` throws, which the kernel's own `uncaughtException` handler would
  turn into a whole-application teardown over a fault in the health endpoint.
  The socket is `unref`'d and dispose-only, so the replacement ignores rather
  than reports. `@btravstack/http-server`'s `httpRuntime` carries the same pair
  for the same reason.

- **`registry.closed()` is monotonic, and that is why the report is honest.**
  `completed` is `closed() - closedAtStart`. The obvious
  `inFlightAtStart - abandoned` goes negative the moment a unit starts after the
  sample and closes before the deadline.

- **`abortAll` iterates the live `Set`,** so a unit started synchronously from an
  abort listener is visited by the same pass. The `Set` holds the
  `AbortController`s, and each one's `signal` is on both the work callback's
  parameter list **and** the unit's ambient record, so one `abort()` is seen by
  a runtime that takes the parameter (`@btravstack/http-server`) and by one that
  cannot (`@btravstack/temporal-worker`, `@btravstack/amqp-worker`, whose work callback is
  the library's `next()`). Do not mirror the record's `signal` onto a second
  controller: the identity is what the guard asserts.

- **`unitOutcome()` is settled BEFORE the fork's teardown runs.** `run`'s
  wrapper in `start.ts` records the work's outcome (`settleUnit`, keyed by the
  record in a `WeakMap`, so the record itself stays the fixed four fields) in
  the same `finally` that resolves `settled`, synchronously and before it
  awaits `closing` — a unit module's `onStop` is what reads it
  (`@btravstack/observability`'s `UnitSpanModule` marks a failed unit's span
  by it), so recording it after the teardown would answer `undefined` to the
  one reader it exists for. `unit-module.spec.ts` → _"tells the unit's own
  teardown that its work settled ok"_ and _"… that its work failed"_.

- **`units.ts` uses `fromSafePromise`, not `fromPromise`.** The promise cannot
  reject — the work's own throw is caught by `flatMap`'s throw-to-defect net once
  the inner `Result` is unwrapped — and there is no cause a `qualify` could
  triage into a modeled error.

- **The fork is the runtime's to START, through `UnitHost.fork`, and the
  kernel's to CLOSE — and both halves of that split are load-bearing**
  (`unit-module.spec.ts` guards them). `fork` calls `Module.forkScope` with a
  `use` callback that resolves the built `Context` to the caller (through a
  `Promise.withResolvers` named `ready`) and then **holds the scope open**
  by returning a second deferred (`settled`) that only resolves once the
  unit's own work has settled — so the fork's teardown still runs while the
  unit's ambient record is open — a span's `onStop` logs under the request's
  own trace id (_"builds and tears down inside the unit's own ambient
  record"_) — and the unit is not counted closed until the scope is, because
  `run`'s `finally` awaits the fork's `closing` promise before letting
  `registry.run`'s own callback return (_"keeps a unit in flight until its
  scope has closed"_: the teardown is held open across `requestDrain()`, and
  the report says `inFlightAtStart: 1, completed: 1`). The fork passes its
  own `onTeardownError`, which **emits and does not push**: `teardownErrors`
  is the application scope's array and rides the exit report, and a per-unit
  finaliser failing on every request would grow it without bound (_"reports
  a failing unit teardown as an event and keeps it off the exit report"_). A
  construction failure — the module never reaches `use` — is recovered onto
  `ready.reject(cause)` before `.get()` resolves `closing`, so the caller's
  `fork(...)` call settles as a `Defect` instead of hanging forever
  (_"recovers a fork's construction failure onto the caller's defect
  path"_). A unit forks once: a second `fork` call sees `closing` already set
  and short-circuits into a rejected promise, `"a unit forks its scope
  once"` (_"reports a second fork in one unit as a defect"_) — two open
  scopes per unit is the design this rejects, not an oversight. A fork
  issued **after** the unit has settled is a defect on its own separate
  latch (`hasSettled`, set in the same `finally` that resolves `settled`),
  `"a unit forks after it has already settled"`: nothing awaits such a
  scope, so nothing would supervise its `onStop` (_"reports a fork issued
  after the unit has already settled as a defect"_). With no
  runtime-side `fork` call at all, the work receives `{ ctx: runtimeCtx,
  fork }` and never opens a second scope, zero overhead beyond the `fork`
  closure itself.

- **A unit override is applied at boot and substituted at the fork, by module
  identity** (`unit-overrides.ts`). `start` reads `UnitOverrides` off the
  built context — a set port, so a graph `overridden` never touched reads
  `[]` and pays one empty `Map` — synchronously ahead of `runtime.start`, in the
  callback di runs inside a `flatMap`,
  so a kind the runtime's `units` does not bind, a port that kind's module
  does not provide, two overrides for one port in one kind (di's own
  duplicate-override rule, which would otherwise fire only at the first
  fork), or a module bound under two kinds is the boot's `Defect`
  before the runtime is started (`unit-overrides.spec.ts`). The fork then
  swaps `substitutes.get(module) ?? module`; the map is filled before
  `runtime.start` runs, so no fork can read it empty. `provides` is the same
  tree walk `providesEnv` already was, now shared. Keyed by identity rather
  than kind because `UnitHost.fork` is handed a module — widening that
  signature to carry a kind would have been a contract change for every
  runtime, where `Runtime.units` is one optional field a runtime that never
  meets an override can omit.

- **Placement is lifetime, and the kernel holds both edges of it** (#548). The
  root builds once per running app; a unit module once per unit, over the
  application context, which holds every service — so a unit reads root
  infrastructure with nothing forwarded. `rebuildGuard` (`unit-overrides.ts`)
  compares a unit module's tree with the `Kernel` wrap's (so `Env` counts): a
  unit module providing a port the application tree already provides would
  shadow the application's instance with one built and released per unit. It
  runs at boot over every module `Runtime.units` lists, beside
  `unitSubstitutes`, and again at `fork` over the module actually forked —
  `units` is optional and a runtime may fork a module it never listed — so the
  refusal is the boot's defect or that fork's, and a module is walked once.
  The one exemption is a member of the SAME set port, keyed by class rather
  than id: the fork appends it to the application's members (`noObserverMember`
  is shared by design). A set port meeting an ordinary one under one id, or
  two classes sharing an id, is refused like a rebuild — the fork would spread
  a scalar or overwrite a set. The other edge is a type: `UnitNeedsOf` turns a unit's `Env` need
  into a port nothing provides, whose id is the sentence `start` prints, so
  configuration is never parsed per unit; a `Config.provider` cannot sit in a
  unit at all, since `AnyUnitModule`'s error channel is `never`. An application
  provider capturing a unit-scoped port needs no rule: the root never holds
  one, so it is an ordinary unmet need. Guarded by `application-scope.spec.ts`
  (one parse across units, two simultaneous apps apart, an invalid value only
  a unit reads failing the boot, each scope's release once, the rebuild
  refusal at boot and at an unlisted fork, the set/ordinary collision, and a
  same-set member allowed) and `start.test-d.ts`'s three arms after `InferredUnit`.

- **`options.signals === false` disables the uncaught handlers too.** One flag,
  two handler families, because both are process-global and a test harness needs
  all of them off together. Worth knowing before reading the option's name as
  narrower than it is.

- **Only the first uncaught exception or unhandled rejection is reported.** The
  shutdown it triggers may produce further noise, and the exit report names one
  cause.

- **The `stop()`/`requestDrain()` deferred resolves once**, and that is the
  platform's promise rather than a guard of ours: `Promise.withResolvers`'
  `resolve` is idempotent, so the second SIGTERM — and the uncaught handler
  racing a signal — cannot rewrite the reason an application stopped.

`Observers` (`src/observation.ts`), the set port every starter reports
through: the reasoning is the root `AGENTS.md`'s _Observability is a set port,
never a flag_, and the surface is `docs/reference/core/observability.md`.
`observed(observers, operation, call, settled?)` is `observe` wrapped around
one `() => AsyncResult<T, E>`, settling from whichever channel the call comes
back on, with `settled.ok` / `settled.failure` replacing either default where a
starter has more to say. It exists so cache, mailer and storage do not each
carry the same `tap`/`tapFailure` pair; `observation.spec.ts`'s `observed`
block pins both defaults, the defect arm and both hooks. Startup and finisher
throws are isolated individually and dropped, without recursive reporting.
A synchronous throw from the operation itself enters the defect channel, and
valid finishers still receive the original outcome exactly once. A broken
settlement-shaping hook falls back to the ordinary settlement, without changing
that outcome.

**Application infrastructure exports are shared across transport roots.**
`infrastructureExports` discovers only publicly visible `Logger` and
`HealthChecks` ports through imported modules and root providers. HTTP and
worker starters add their runtime ports themselves. The runtime discovery and
`InfrastructureExports` type must agree; private and business ports stay hidden.
