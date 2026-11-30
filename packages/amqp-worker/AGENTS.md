# packages/amqp-worker

The Node floor is `>=26.1`, like every package (native `Temporal`, `crypto.randomUUIDv7`); it already exceeds the required `@amqp-contract` peers.

The AMQP starter's decisions, gotchas and exclusions. Its surface — every
export, option and default — is `docs/reference/amqp-worker.md`, and the root
`AGENTS.md` is the authoritative spec for the kernel and the conventions; this
file holds what only matters when you are working under
`packages/amqp-worker/`. Keep it in sync with the code in the same commit: the
doc-samples gate compiles the `ts` fences of `README.md` and the reference
page, never this file.

## Decisions and gotchas

- **Serving fixtures propagate startup failures before waiting for deliveries.**
  `runtimeInfo()` resolves with `undefined` when startup fails; its resolution
  alone does not prove a consumer exists. Real-quorum serving fixtures set
  `AMQP_CONNECT_TIMEOUT_MS` to 15s inside the existing 30s test budget: cold
  quorum topology under full gate load exceeded the default 5s deadline and was
  misreported as a delivery timeout. The broken-broker and configuration-binding
  tests keep their deliberately smaller budgets; delivery waits keep theirs.
  The slice-only fixtures use classic queues: their subject is DI composition
  and broadcast routing, and cold quorum cluster formation also hit RabbitMQ's
  own deadline under full gate load. The runtime fixtures retain quorum coverage.

- **`connectTimeoutMs` covers topology setup as well as the connection.**
  `@amqp-contract/worker` waits for exchanges, queues and bindings before its
  channel is ready. A deployment creating several quorum queues may need to tune
  `AMQP_CONNECT_TIMEOUT_MS` for that initialization cost; the starter defaults to
  5s.

- **A silent broker is bounded upstream, which is the `^3.0.1` peer floor.**
  Before `@amqp-contract` 3.0.1 (btravstack/amqp-contract#796), `close()` on
  the failure path awaited an in-flight connect that amqplib bounds only with
  a socket timeout, so a broker accepting TCP and never answering hung
  start-up. 3.0.1 defaults that timeout to half `connectTimeoutMs` and stops
  `close()` waiting for the dial; a caller's own
  `connectionOptions.connectionOptions.timeout` is kept and should stay below
  the connect timeout. `amqp-runtime.spec.ts` and `subscription.spec.ts` keep
  the silent-broker cases as the floor's regression guard.
  `@btravstack/amqp-client` holds its own copy of the rule.
- **`broker-log.ts` has a copy in `@btravstack/amqp-client`**, which routes
  the client library's `warn` and `error` lines to `Observers` the same way
  under `component: "amqp-client"`. Neither package depends on the other;
  change both copies together.

- **`AmqpModule`'s return type is di's own `Module(name)({...})` over the
  augmented tuples, never a named alias.** A named generic alias was tried and
  removed: declaration emit keeps it unreduced and cannot name imported
  modules' internal ports (TS2883, measured on `HttpModule`). The package's
  `consuming` fixture composes every `serve` / `serveBroken` app through the
  sugar.
- **`AmqpHandlers(contract)`** takes the contract as a value only its type
  reads. Same shape as `@btravstack/http-server`'s `OrpcRouter(contract)` and
  `@btravstack/temporal-worker`'s `TemporalActivities(contract)` — unlike
  `@btravstack/config`'s `Config.provider(name)(schema)`, which keeps its
  name because several config slices per application is normal. A
  hand-written `Provider(port)(…)` over the same port still works everywhere
  this one does.

- **`AmqpModule` also takes `needs`**, forwarded to di's own — what this
  root's OWN providers expect from outside. The starter's `Env` is not among them: the
  starter is an import, and an import's needs travel without being restated. A
  root that provides a config provider of its own owes it, inferred, and may
  state it as `needs: [Env]`. The sugar
  **re-declares di's `NeedsGate`** over its augmented tuples, so a root that
  states `needs` is checked at THIS call; one that does not (the usual root)
  has its needs inferred and `start` names any it leaves unsupplied — see
  `packages/di/AGENTS.md`'s **Module visibility**.

- **The `context.unit` record is built by a wrapper on the piece, not by the
  middleware**, and that is the decision. `messageUnits` leaves the forked `Context` on the
  dispatcher's context under a symbol; each piece's `sync` return is wrapped
  once, as di constructs it, so a delivery costs one `unitRecordOf` and one
  context object. The alternative — threading a `key → record` map from the
  composing call into `createWorker` — cannot reach a hand-composed
  `amqp({ contract })`, which takes its handlers as a NEED and never sees the
  provider; the record travelling WITH the piece that declared it has no such
  hole. A symbol rather than a name for the same reason
  `@btravstack/http-server` namespaces its own: a handler written against the
  `{ inject, sync }` arm destructures `context`, and an internal key would be
  sitting in it.
  `HANDLER_PREFIX` — the **value** — stays unexported from `index.ts`: an
  application never constructs a port id by hand, so nothing outside this
  package legitimately needs the string. `handler.ts` imports
  `AnyAmqpContract` from `amqp-runtime.ts` with `import type` — erased by
  `verbatimModuleSyntax` — while `amqp-runtime.ts` imports `HANDLER_PREFIX`
  from `handler.ts` as a value, so the two files reference each other in the
  type graph with **no runtime cycle**.

- **`amqp()` is not exported; `AmqpModule` is the only root.** `start` reads
  the runtime off a root's exports, so a plain `Module` over the bare starter
  had to export `AmqpRuntime` by hand — a technical export the sugar writes
  itself — and the sugar requires `handlers`, so no root can omit them.

- **`unit?: { message?: Unit }`**, on `AmqpModule` and `amqp()` — the module
  that `messageUnits`, the worker's dispatch middleware, forks around every delivery, **seeded with the
  validated message on `AmqpMessage(contract)`**.
  Built after the message is validated, before the handler runs; torn down
  when the unit closes. There is exactly ONE kind, `message`: a delivery is a
  delivery, where `@btravstack/http-server` has a kind per authentication
  scheme, so no fallback question arises and an unbound `unit` simply forks
  nothing.

- **The first contract a runtime owes — "get the answer out of the process
  inside the unit" — is DELEGATED here, not skipped.** The unit closes when
  `next()` settles, and the ack goes out after it: the middleware does not wrap
  the acknowledgement, because `@amqp-contract/worker` owns it. What keeps the
  contract is the drain — `worker.close()` waits for the deliveries it has
  already taken, and `Serving.stop` waits for that — so the transport is not
  torn down under an ack in flight. Do not "fix" the middleware to wrap the ack:
  it would put the library's own retry and dead-letter routing inside a unit
  whose settling the kernel reads as "this work is finished", and the three-way
  ack/nack/DLQ split is deliberately not this package's (thesis #3).
- **The kernel's per-unit `AbortSignal` rides the ambient `currentUnit()`
  record, and there is no other route to it here.** This transport also has no cancellation story of its own to fall
  back on: a **redelivery** is recovery, not
  cancellation. So a handler that must stop when the kernel stops waiting reads
  `currentUnit()?.signal`, and what it answers is its own business —
  `examples/order-amqp-worker`'s `orderNotifications` returns a
  `RetryableError`, which hands the message to the next worker.

  **That arm SPENDS a retry, and four places used to say it left the delivery
  un-acked.** Measured against `@amqp-contract/worker@3.0.0-beta.7`:
  `publishForRetry` republishes a copy with `x-retry-count + 1` and then
  **acks** the original — to the queue itself in `immediate-requeue` mode, to
  the tier's wait queue under `ttl-backoff`. Only a **quorum** queue in
  `immediate-requeue` mode nacks with `requeue: true`. The consequence is the
  reason the claim was worth correcting rather than merely tidying: every
  in-flight message when a pod drains past its deadline comes back one attempt
  poorer, so a rollout can dead-letter work that nothing was wrong with.

- **`@amqp-contract/worker` is a peer; `@amqp-contract/contract` is not.**
  The package's value imports (`TypedAmqpWorker`) and its public types
  (`WorkerInferHandlers`, through `HandlersInstanceOf`) live in `worker`, and
  bundling it cost more than an order of magnitude of dist size: 344 KB at the
  commit where it was still bundled, a few KB peered. Re-measure with
  `pnpm --filter @btravstack/amqp-worker build` rather than trust either
  figure.
- **Not included, deliberately**: `Result` → ack / retry / DLQ, which is a
  **three-way** split rather than the library's alone. A modeled
  `RetryableError` / `NonRetryableError` is routed by `amqp-contract`'s own
  dispatch against the queue's `retry` config; a `Defect` is **not** — it is
  nacked once, immediately, under its original routing key, never touching
  that budget — so a handler must recover an infrastructure `Defect` into a
  `RetryableError` itself or "infrastructure comes back" is false on this
  transport. `retry: { mode: "ttl-backoff", maxRetries: 3 }` also means
  **four** total attempts (first plus three retries), not the same count as
  Temporal's `maximumAttempts: 3`.
- **Cross-cutting concerns: the question does not arise here.** There is no
  origin, no preflight and no browser, so CORS and security headers are
  meaningless on this transport, and the connection is already authenticated —
  by the broker, at `url` / `connectionOptions`, before a delivery exists.
  Per-message identity is a **field on the contract's own envelope**, the way
  `tenantId` already is: the same argument-not-ambient trade
  `examples/order-amqp-worker` makes, and nothing this package reads. Limiting
  throughput is **prefetch**, reachable through
  `defaultConsumerOptions` — typed as the library's `ConsumerOptions` since
  issue #25 landed — a different question from this one. `@btravstack/contract` is dependency-free, so its marker combinator
  _would_ work over an AMQP contract; it is deliberately not wired, because
  there is nothing here to authenticate **from**.

`AmqpModule` automatically exports publicly available `Logger` and `HealthChecks`
ports, including whole-module re-exports and providers declared at the root.
It keeps private infrastructure hidden and business exports explicit.

## Scoped broadcast subscriptions

`amqpSubscription` is a resource, never a runtime: it opens and closes with
the DI scope, so HTTP deployments keep one runtime. It accepts a consumer
contract on explicitly ephemeral queues, refuses RPCs and empty subscriptions,
and validates the queue posture before connecting. The application names each
replica's queues; there is no shared durable queue competing across replicas.

Its handlers retain the upstream parameter types but may return synchronously
or use their own modeled errors. A wrapper observes every outcome and always
returns success to the worker, so neither a refusal nor a defect enters retry
or dead-letter routing. Poison payloads are the contract's explicit drop policy.
Health reports the worker connection only; upstream exposes no consumer-cancel
signal. Scope cleanup uses the worker's bounded close and the kernel's stop
deadline still bounds application teardown.

The worker peer starts at `3.0.0-beta.12`: the scoped subscription's health
check uses its public `isConnected()` and its binding regressions use the released
`defineContractBinding` API.
The worker and contract keep the same catalog train. Its standard-schema
dependency requires unthrown `^5.11.0`, which is this package's peer floor too;
the isolated strict-peer consumer install verifies both together.

`InvalidAmqpSubscription` names configuration refusals; `SubscriptionHandlers`
is the exported contract-typed handler record, so consumers can name it without
rebuilding upstream parameter inference. Both appear in the reference export index.

Physical runtime resource bindings preserve logical consumer/RPC keys. Handler
ports and message units therefore remain compatible with bound topology; no
implicit global prefix belongs in this starter. The contract library owns full
resource materialization and the application owns admitted tenant routing.

`AmqpModule` infers its contract from the `contract` property only (`NoInfer` on
handlers). Otherwise an existing handler provider makes inference select its
original physical topology, refusing a compatible deployment binding. Type
regressions run on both compiler trains and still reject changed payloads.
