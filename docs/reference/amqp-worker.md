---
title: "@btravstack/amqp-worker"
description: The AMQP starter — AmqpModule, AmqpHandlers, AmqpRuntime, AmqpConfig and AmqpInfo, the unit per delivery, the drain with one deadline, and the three-way ack/nack/dead-letter split it declines to own.
---

<!-- doctest: prelude
import { Logger, Tracer } from "@btravstack/core";
import { AmqpHandler, AmqpHandlers, AmqpModule } from "@btravstack/amqp-worker";
import { observability } from "@btravstack/observability";
import { otel } from "@btravstack/observability/otel";
import { OkAsync } from "unthrown";
import { OrderDatabase, OrderPersistenceModule } from "@btravstack/example-order-infrastructure";
import { MessageUnitModule } from "../../message-unit.js";
import { orderContract } from "@btravstack/example-order-amqp-contract";
import { OutboxStore, configuredOutboxTenants, outbox } from "@btravstack/outbox";
import { orderAmqpClient, orderPublisher } from "../../outbox-publisher.js";
import { AuditSlice } from "../../slices/audit/module.js";
import { NotificationsSlice } from "../../slices/notifications/module.js";
-->

# @btravstack/amqp-worker

> **Reference.** A complete, structured description of the AMQP starter's
> public surface: every export of `@btravstack/amqp-worker`, its options and
> defaults, what a delivery becomes, and how its drain meets the kernel's
> deadline. For the task, see
> [Consume AMQP messages](/how-to/consume-amqp-messages); for the reasoning,
> [Starters](/explanation/starters) and
> [The kernel maps nothing](/explanation/the-kernel-maps-nothing); for the
> worked example, [Order AMQP worker](/examples/order-amqp-worker). Generated
> signatures are under [API reference](/api/amqp-worker/).

## Exports

`packages/amqp-worker/src/index.ts` exports exactly this:

| Export                       | Kind  | What it is                                                                                                                                                                                                                        |
| ---------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AmqpModule`                 | value | `AmqpModule(name)({ contract, handlers, url?, connectionOptions?, defaultConsumerOptions?, connectTimeoutMs?, unit?, imports?, provides?, exports?, needs? })` — a di `Module(name)({...})` that also takes the handlers provider |
| `amqpSubscription`           | value | `amqpSubscription(name, { contract, settings, inject?, sync })` — a scoped best-effort broadcast consumer beside the process runtime                                                                                              |
| `InvalidAmqpSubscription`    | value | A modeled startup failure whose `subscription` field names an invalid subscription configuration                                                                                                                                  |
| `SubscriptionHandlers<C, E>` | type  | The contract-typed subscription handlers, accepting synchronous work or `Result` / `AsyncResult` outcomes                                                                                                                         |
| `AmqpModuleOptions`          | type  | The options object `AmqpModule(name)` takes                                                                                                                                                                                       |
| `AmqpHandlers`               | value | `AmqpHandlers(contract)` — the builder on the starter's own handlers port, typed for `contract`, so the next call is `{ inject: { name: Dep }, unit?, sync }`, or `([pieces])` to compose one provider per consumer/rpc           |
| `HandlersPortOf<C>`          | type  | The handlers port's class typed for `C` — what a composed `orderHandlers`'s `.port` is                                                                                                                                            |
| `HandlersInstanceOf<C>`      | type  | That port's instance typed for `C` (service `WorkerInferHandlers<C>`)                                                                                                                                                             |
| `AmqpHandler`                | value | `AmqpHandler(contract, key)` — one consumer or rpc as a provider of its own, typed by `key` alone; the next call is `{ inject: { name: Dep }, unit?, sync }`, and the piece is what `AmqpHandlers(contract)([...])` composes      |
| `HandlerPortOf<C, K>`        | type  | One piece's port class, typed for the one key `K` it implements                                                                                                                                                                   |
| `AmqpMessage`                | value | `AmqpMessage(contract)` — the port the delivery is **seeded** on, typed by that contract's own messages; a unit module names it in `needs` and injects it                                                                         |
| `AmqpMessageOf<C>`           | type  | The union of every message `C` declares — what `AmqpMessage(C)` carries                                                                                                                                                           |
| `AmqpMessagePortOf<C>`       | type  | `AmqpMessage(C)`'s port class, typed for `C`                                                                                                                                                                                      |
| `AmqpOptions`                | type  | the starter's own options, which `AmqpModule` takes beside `handlers` and the module lists                                                                                                                                        |
| `AmqpConnectionOptions`      | type  | The connection tuning `TypedAmqpWorker.create` accepts — heartbeat, reconnect interval, `findServers`, TLS/socket options; reached by index, since the library does not export it by name                                         |
| `AmqpRuntime`                | value | `class AmqpRuntime extends RuntimePort<Runtime<never, AmqpInfo>> {}` — the runtime's port                                                                                                                                         |
| `AmqpConfig`                 | value | `class AmqpConfig extends Port("AmqpConfig")<{ url: string; connectTimeoutMs: number }> {}` — the broker, bound from `AMQP_URL` and `AMQP_CONNECT_TIMEOUT_MS`; a publisher sharing the consumer's broker reads it too             |
| `AmqpInfo`                   | type  | `{ readonly queues: readonly string[] }` — published on `Serving.info` once consuming                                                                                                                                             |

`HandlersPortOf<C>` / `HandlersInstanceOf<C>` / `HandlerPortOf<C, K>` are
exported as **types only**, and only because declaration emit forces it: an
application that composes `orderHandlers = AmqpHandlers(contract)([piece,
piece])` and exports it by name (or a slice that exports one piece by name)
needs to be able to print that type, and a type built from an unexported
alias fails TS4023 ("has or is using name 'ID' … but cannot be named") the
moment it tries. `AnyAmqpContract` —
`Parameters<typeof TypedAmqpWorker.create>[0]["contract"]`, the bound on
`contract` — lives in `src/amqp-runtime.ts` and is **not** exported from the
entry point; it is extracted from the worker's own signature so
`@amqp-contract/contract` stays out of the peer range. The **values** behind
the two handlers ports stay unexported on the same terms as
`AnyAmqpContract`: `AmqpHandlersPort` — `Port("AmqpHandlers")`, the starter's
own handlers port, declared once — and `HANDLER_PREFIX` (`handler.ts`), the
string prefix a piece's port id carries. Nothing outside this package
legitimately constructs a provider against either bare port — a consumer
always goes through `AmqpHandlers(contract)` or `AmqpHandler(contract, key)`,
both of which cast it to the typed alias — so there is nothing a value export
would help with. `HandlerKeyOf<C>` (`handler.ts`) is unexported for the same
reason: nothing outside that file needs to name a bare key. The port is
reached as `provider.port` when a caller needs it.

## `AmqpModule(name)({...})`

Everything `Module(name)({...})` takes, plus the contract, the handlers
provider and the starter's own options. It is the only way to compose the
starter: it imports it, prepends `handlers` to `provides`, prepends
`AmqpRuntime` to `exports` — `start` reads the runtime off the root's exports —
and hands the augmented tuples to di's own `Module(name)`.

| Option                   | Required | Default                                                       | What it is                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------ | -------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`               | yes      | —                                                             | an `amqp-contract` contract; the queues consumed are read off its `consumers` and `rpcs`                                                                                                                                                                                                                                                                                                                                    |
| `handlers`               | yes      | —                                                             | the handlers **provider** — a `Provider<HandlersInstanceOf<TContract>, E, N>`, what `AmqpHandlers(contract)({ inject?, unit?, sync })` returns for **this** `contract`, one entry per `consumers` / `rpcs` key; one built for another contract fails at the call                                                                                                                                                            |
| `url`                    | no       | read from `AMQP_URL`                                          | pins the broker — a test's container                                                                                                                                                                                                                                                                                                                                                                                        |
| `connectionOptions`      | no       | `amqp-connection-manager`'s own, plus a handshake timeout     | `AmqpConnectionOptions`, the connection tuning `TypedAmqpWorker.create` accepts: heartbeat, reconnect interval, `findServers`, TLS/socket options. Unless `connectionOptions.connectionOptions.timeout` is set, amqplib's handshake socket timeout is half the connect timeout                                                                                                                                              |
| `defaultConsumerOptions` | no       | unset — and `@amqp-contract/core` then applies `prefetch: 10` | `@amqp-contract/worker`'s `ConsumerOptions`, applied to every handler: `prefetch` (the throughput knob — `"unbounded"` is the no-cap spelling, and unset is **`10`**, not uncapped), `priority`, `arguments`, `consumerTag`, `exclusive`                                                                                                                                                                                    |
| `connectTimeoutMs`       | no       | read from `AMQP_CONNECT_TIMEOUT_MS` (default `5000`)          | pins how long `create` waits for the connection; a **top-level** `CreateWorkerOptions` field, not one under `connectionOptions`, where setting it is silently inert. The library's own default is 30 s — longer than most orchestrators wait before restarting the pod                                                                                                                                                      |
| `unit`                   | no       | unset — dispatch runs unchanged                               | `{ message?: Unit }`, the unit module forked around every delivery and **seeded with the validated message on `AmqpMessage(contract)`** — built after validation, before the handler runs, torn down when the unit closes; a bound module's own unmet needs join this root's (less the seeded port), refused the same way an unmet handlers port is. **Gated** against what the pieces declared — see [The unit](#the-unit) |
| `imports`                | no       | `[]`                                                          | the application's modules                                                                                                                                                                                                                                                                                                                                                                                                   |
| `provides`               | no       | `[]`                                                          | the application's own providers                                                                                                                                                                                                                                                                                                                                                                                             |
| `exports`                | no       | `[]`                                                          | the application's own exports; `AmqpRuntime` is added                                                                                                                                                                                                                                                                                                                                                                       |

The worked composition root, from `examples/order-amqp-worker/src/module.ts`:

<!-- doctest: group=order-amqp-worker -->
<!-- doctest: defer -->

```ts
export const OrderAmqpWorker = AmqpModule("OrderAmqpWorker")({
  contract: orderContract,
  handlers: orderHandlers,
  imports: [
    OrderPersistenceModule,
    NotificationsSlice,
    AuditSlice,
    observability(),
    otel(),
    outbox(),
    orderAmqpClient,
  ],
  provides: [orderPublisher, configuredOutboxTenants()],
  // Forked per delivery, after the message is validated: where the envelope's
  // `tenantId` becomes the fork's `Tenant`.
  unit: { message: MessageUnitModule },
  // What a spec reads back out of the application scope. The fork needs no
  // export: a unit reads whatever this root can see.
  exports: [OutboxStore, OrderDatabase],
});
```

`NotificationsSlice` and `AuditSlice` are each a slice module exporting one
**piece** of `orderHandlers` — see the composing form below and
[Split a worker into slices](/how-to/split-a-worker-into-slices) — imported
here because `orderHandlers`'s own `deps` are the pieces' ports, and di
discovers a provider only through a module's `imports` / `provides`, never
through another provider's `deps`.

[`observability()`](/reference/observability) is a second starter, not this
package's business: it brings the `Logger` the handlers write
to, bound from `LOG_LEVEL`, JSON per line on stdout, every line carrying the
delivery's own unit.

### RED metrics, reported always and collected when you ask

The runtime REPORTS rate, errors and duration at the unit seam — the one place a
framework that owns the unit lifecycle gets them for free — and an observer is
what turns a report into a measurement. Reporting always happens; **collection
happens when `otel()` is composed**, and not before:

| Instrument                   | Kind          | Dimensions           |
| ---------------------------- | ------------- | -------------------- |
| `btravstack.amqp.operations` | counter       | `handler`, `outcome` |
| `btravstack.amqp.duration`   | histogram (s) | the same two         |

`instrumented` is gone. Every unit is handed to `Observers`, and this module
contributes a no-op member of its own — so a graph composing no observability
owes nothing, and an operation costs one inert call per module that reads the
port. Composing [`observability()`](/reference/observability) writes the
failures as lines; composing `otel()` beside it opens the spans and mints
`btravstack.<component>.operations` and `.duration`.

**The dimensions are chosen for cardinality, and what is absent matters more
than what is present.** `handler` is the `consumers`/`rpcs` key, so the contract bounds it; the payload is nowhere near the attributes. `outcome` counts a **defect** as an error, not as a silence — a count that skipped defects would report a healthy rate while every delivery went to the dead-letter queue.

**A delivery the schema refuses never reaches that operation**, and a second
one covers it. The library validates before the handler middleware runs and
nacks a poison message there, so `delivery` and its `outcome` genuinely cannot
see one — which is the failure the paragraph above claims to prevent, arriving
by the one route it does not watch. So the library's own diagnostics are
operations too: `component: "amqp"`, `name: "broker"`, `attributes: { level }`
(`warn` or `error`), with the library's message on the unbounded `details` side
and its cause on the line. That is also where a server-initiated consumer
cancel, a spent retry budget and a failed retry publish arrive — every one of
them a permanent condition this package's `Serving` cannot see, and every one
of them previously written into a logger the library had never been given.
`debug` and `info` are dropped: an observer writes no line for a successful
operation, so mapping them to `outcome: "ok"` would discard them anyway.

## `AmqpHandlers(contract)`

The first call fixes the contract type (the value is otherwise unused) and
returns a builder on the starter's handlers port, typed for `C` — so
the second call is `{ inject?, unit?, sync }`, whose `sync` hands back the whole
handlers record, checked against the contract before any module sees it (a
record missing a consumer, or with a typo'd key, is refused here), and the
provider carries the port as `provider.port`. It is `{ inject?, unit?, sync }`
rather than di's whole arm set for **parity**: `api.OrpcRouter(contract)` and
all three packages' piece factories spell it that way, so one arm across the
family is one surface to learn and one to keep. `unit` declares the ports
**every** entry of the record reads off `context.unit`, resolved out of the
per-delivery fork exactly as a piece's are and gated by `AmqpModule` the same
way — so a worker that has not outgrown one function needs no slicing to reach
it. There is no name to give: a consumer serves one handlers
record as it boots one runtime, so the port is the starter's — one
`Port("AmqpHandlers")`, generic at the value level and fixed per contract at
the type level (`HandlersPortOf<C>`, the move the kernel's `RuntimePort`
makes) — and two handlers providers in one graph are di's duplicate-provider
defect at build. Each handler is a bare
function of the message its consumer declares; `WorkerInferHandlers<C>`
accepts it with nothing wrapped around it, and no context is injected. A
record covers **every** consumer and rpc the contract declares —
`orderContract` has two, `orderNotifications` and `orderAudit`, both reading
the one `orderChanged` event on their own queue:

```ts
export const orderHandlers = AmqpHandlers(orderContract)({
  inject: { logger: Logger },
  sync: ({ logger }) => ({
    orderNotifications: ({ input: message }) => {
      const { tenantId, id, payload } = message.payload;
      logger.info(
        payload === null
          ? "order gone — notifying"
          : "order placed — notifying",
        {
          tenantId,
          orderId: id,
          ...(payload === null ? {} : { quantity: payload.quantity }),
        },
      );
      return OkAsync();
    },
    orderAudit: ({ input: message }) => {
      const { tenantId, id, occurredAt, payload } = message.payload;
      logger.info("recording an order change", {
        tenantId,
        orderId: id,
        occurredAt,
        change: payload === null ? "removed" : "placed",
      });
      return OkAsync();
    },
  }),
});
```

`examples/order-amqp-worker` no longer calls `AmqpHandlers` this way — its two
consumers are each a slice's own piece instead (below) — but the monolithic
form is unchanged, and still what
[Consume AMQP messages](/how-to/consume-amqp-messages) teaches for a worker
that has not outgrown one function.

A third call composes several **pieces** instead of one record:
`AmqpHandlers(contract)([piece, piece, ...])`, where each piece is what
`AmqpHandler(contract, key)({ inject: { name: Dep }, unit?, sync })` returns. Di constructs every
piece first — they are the composed provider's own `deps`, declared under the
very key each piece's port id carries, so the services record IS the handlers
record. Every key the contract declares must be covered: an array
missing one is refused at the call, against an
`"UNCOVERED HANDLERS — the contract declares a consumer this array does not cover"`
marker. The diagnostic is a three-line `TS2769` and the sentence is at the
**tail of the third line**, past three hundred characters of the caller's own
contract type — measured, and not shortenable from inside this package. The
missing key is named beside it, whatever the array's length: the refusal is a
tuple as long as the array you wrote, so TypeScript lines the two up element by
element and reports one error on the trailing element — measured on a
one-element array, `is not assignable to type 'readonly ["UNCOVERED HANDLERS —
…", "right"]'`. A piece built for another contract
is refused too, structurally, since its port's service is that contract's
handler for the key. `Uncovered` checks coverage, not injectivity, so two
pieces claiming the same key still type-check together; di's duplicate-provider
defect at build catches it only once **both** end up discharged as providers
in the same graph — wire in just one and the other is silently unregistered,
with no diagnostic. The composed provider's own `deps` are
the **pieces' ports**, not what a piece closes over, so the pieces themselves
still need discharging like any other need — typically `provides: [...]` on
the module, or a slice module that exports its own piece.

## `AmqpHandler(contract, key)`

One consumer or rpc, as a provider of its own: the port id carries the
contract key (`` `AmqpHandler:${key}` ``, `HANDLER_PREFIX` stripped by the
composing form to recover it), so two slices claiming one consumer is di's
duplicate-provider defect rather than a silent merge. `contract` types `key`
and the handler; a key the contract does not declare is refused at the call —
there is nothing to type it by — and a handler whose message has drifted is a
compile error here rather than at the root. There is no name to give and
nothing minted by hand: the provider carries its port as
`provider.port` (`HandlerPortOf<C, K>`).

The options are `{ inject?, unit?, sync }` — this package's own record, not
di's whole arm set. `unit` names the ports the handler reads off
`context.unit`, and `sync`'s return is typed by that record while the port it
lands on keeps the context-free handler shape. `value` **could** have carried
the same record — the declared record is what types it either way — and was
dropped for consistency with `@btravstack/http-server`'s `OrpcController`, so
one arm reads the same on all three transports. A piece with no services is
`{ inject: {}, sync: () => handler }`.

<!-- doctest: isolate
import { AmqpHandler, AmqpHandlers } from "@btravstack/amqp-worker";
import { Logger } from "@btravstack/core";
import { OkAsync } from "unthrown";
import { orderContract } from "@btravstack/example-order-amqp-contract";
-->

```ts
const orderNotifications = AmqpHandler(
  orderContract,
  "orderNotifications",
)({
  inject: { logger: Logger },
  sync:
    ({ logger }) =>
    ({ input: message }) => {
      logger.info("order changed", { orderId: message.payload.id });
      return OkAsync(undefined);
    },
});

const orderAudit = AmqpHandler(
  orderContract,
  "orderAudit",
)({
  inject: { logger: Logger },
  sync:
    ({ logger }) =>
    ({ input: message }) => {
      logger.info("order audited", { orderId: message.payload.id });
      return OkAsync(undefined);
    },
});

const orderHandlers = AmqpHandlers(orderContract)([
  orderNotifications,
  orderAudit,
]);
```

## `AmqpConfig`, and the environment

Bound through [`Config.provider`](/reference/config); each option pins its
field — explicit > environment > default, per field.

| Variable                  | Default                 | Parsed by        | Notes                                                                 |
| ------------------------- | ----------------------- | ---------------- | --------------------------------------------------------------------- |
| `AMQP_URL`                | `amqp://127.0.0.1:5672` | `Config.string`  | the broker                                                            |
| `AMQP_CONNECT_TIMEOUT_MS` | `5000`                  | `Config.integer` | how long `create` waits for the connection and topology to initialize |

A blank value is a `ConfigInvalid` — `startFailed` and exit `78` under
`runMain`.

The startup deadline includes queue declaration and quorum leader election.
Creating several quorum queues can exceed five seconds even when the broker
is reachable. Set `connectTimeoutMs` or `AMQP_CONNECT_TIMEOUT_MS` to fit the
topology and the deployment's startup budget; an expired deadline is a
`RuntimeStartFailed`.

A broker that accepts TCP but never answers the AMQP handshake is bounded the
same way. `@amqp-contract` sets amqplib's socket timeout to half the connect
timeout unless `connectionOptions.connectionOptions.timeout` is set; amqplib
clears it once the connection opens, so an idle connection is unaffected. The
`RuntimeStartFailed` cause then reads `connect ETIMEDOUT`. A caller's own
socket timeout should stay below the connect timeout: at or above it, start-up
also waits out a reconnect interval and the cause loses that reason.

## `AmqpRuntime` and `AmqpInfo`

Declared over the kernel's `RuntimePort` with service
`Runtime<never, AmqpInfo>` — it resolves nothing. Its `start` calls
`TypedAmqpWorker.create({ contract, handlers, middleware, urls: [url], … })`.
`create` reports an unreachable broker as a modeled `Err(ConnectionError)`;
the starter names that tag and maps it to
`Err(RuntimeStartFailed({ runtime: "amqp", cause }))`, which is what keeps an
unreachable broker at exit `1` rather than `70`. Everything else `create` can
fail with — a topology the broker refuses, a bad option, a bug in a provider —
stays a **defect** and exits `70`, which is the distinction the blanket
`recoverDefect` that used to sit here could not make.

`AmqpInfo.queues` is **derived** — every queue named by the contract's
`consumers` and `rpcs`, sorted and de-duplicated — never configured, so
`Serving.info` cannot disagree with what the worker consumes.

## The unit

One unit per **delivery**, `kind: "delivery"`, opened by the starter's own
`WorkerMiddleware`. With no `unit` bound it calls `next()` unchanged, and
`context.unit` is `{}` on every piece. With one bound, the middleware forks it
— after the message is validated, before the handler runs — and tears the fork
down when the unit closes. The ambient
`currentUnit()` record is the only route to the unit's
`AbortSignal` from inside a handler: `currentUnit()?.signal`, aborted at the
kernel's `drainTimeoutMs`. This transport has no cancellation of its own to
defer to — a redelivery is recovery, not cancellation — so answering a
`RetryableError` on an aborted signal is what hands the message to the next
worker.

**It costs one retry from the queue's budget**, which is worth knowing before
building a rollout on it: the library **acks** the original and republishes a
copy carrying `x-retry-count + 1`, rather than leaving the delivery un-acked.
A message already near `maxRetries` therefore reaches the dead-letter queue
because of a deploy. The one exception is a **quorum** queue in
`immediate-requeue` mode, which nacks with `requeue: true`.

| `UnitMeta` field | Value                                                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`             | `randomUUID()`, minted per delivery                                                                                                                               |
| `traceId`        | the trace id of a W3C `traceparent` header, else the publisher's `messageId`, else `correlationId` (an RPC-shaped message), else the minted `id` — non-blank only |

A **delivery tag is not a unit id**: tags are per-channel and restart at `1`
after a reconnect, which `amqp-connection-manager` performs silently
underneath the worker — the one identifier that looks unique per delivery is
not, across exactly the event this library exists to handle.
`consumerTag + deliveryTag` almost fixes it, until `ConsumerOptions` lets a
caller pin `consumerTag`. Minting is the only form of the rule that survives.
A blank `messageId` is ignored rather than adopted, since `""` is not nullish
and would otherwise give every delivery the same trace id. A `traceparent`
header outranks `messageId` because it is the one value minted to span
processes.

### `AmqpMessage(contract)` — the one seeded port

The fork is seeded with the **validated message**, on `AmqpMessage(contract)`.
That is the only entry the worker seeds, and it is what lets a unit module
derive a tenant — or anything else it scopes by — from the delivery rather than
from an ambient record:

<!-- doctest: isolate
import { AmqpMessage } from "@btravstack/amqp-worker";
import { Module, Port, Provider } from "@btravstack/di";
import { orderContract } from "@btravstack/example-order-amqp-contract";
class Tenant extends Port("Tenant")<string> {}
-->

```ts
const Message = AmqpMessage(orderContract);

export const MessageUnit = Module("MessageUnit")({
  needs: [Message],
  provides: [
    Provider(Tenant)({
      inject: { message: Message },
      sync: ({ message }) => message.payload.tenantId,
    }),
  ],
  exports: [Tenant],
});
```

One `Port("AmqpMessage")` call, cast per contract at the type level, so no
contract instantiating it warns about a duplicate id while a module built for
one contract still cannot read another's message. A module naming that port in
`needs` **owes the composition root nothing for it** — the seed discharges it,
and it is subtracted from what `unit` contributes to the starter's `Needs`;
everything else the module needs still surfaces at `start`.

### `context.unit`, and the gate on the module bound

A piece declares the unit-scoped ports its handler may read as `unit:` beside
`inject`, and the handler reads them off `context.unit.name`. The whole-record
arm takes the same `unit:`, applied to **every** entry of the record it hands
back, so a worker that has not outgrown one function reaches `context.unit`
without slicing first. Entries are lazy getters over the forked context — neither writable nor configurable, so a
handler reads what the fork holds and cannot reshape the record under the next
delivery.

That declaration is a promise the **root** has to keep, and nothing else checks
it: the piece and the root are typed independently. So `AmqpModule` **gates**
`unit.message` against what was declared — the union of every piece's record,
collected by `AmqpHandlers(contract)([...])` where the pieces are known, or the
record arm's own `unit:` where the worker is one function — and a
bound module that does not export a declared port is refused against a
`"UNIT DOES NOT PROVIDE — a piece injects a port the bound unit module does not export"`
marker, carrying the offending port. The gate rides the **whole options
record**, not the `unit` property, because a gate on a property is not read
when the property is absent — and a root that declares a piece's `unit:` and
then binds no module at all is exactly the case worth catching.

## The drain, and the one deadline

`Serving.drain(signal)` calls `worker.close({ drainTimeoutMs: null })` —
cancel every consumer, let in-flight handlers finish so their acks land on a
still-open channel, then close — **raced against `signal`**, the kernel's
deadline. `stop()` reuses whatever deadline `drain` armed, so a signal-driven
shutdown never waits twice; called alone, it waits on the worker's own close.

`drainTimeoutMs: null` is deliberate: the library's own default drain timeout
is 30 s, above the kernel's 20 s default, and would quietly win. Passing
`null` removes the second clock instead of requiring it be kept under the
first — one deadline in the process, the kernel's.

When the deadline wins, `close()` keeps running underneath: the connection
stays open and the in-flight handler keeps heading toward its own ack or nack
on the library's clock. The kernel reports the unit `abandoned`, which is
honest about what _it_ waited for. Redelivery happens only once the connection
actually drops — when the **process** dies, not when the kernel's deadline
passes.

## Peer dependencies

`@btravstack/core`, `@btravstack/config`, `@btravstack/di`, `unthrown`,
`@amqp-contract/worker`, `@opentelemetry/api`. `@opentelemetry/api` is a peer
because `@amqp-contract/worker` itself peers on it; `@amqp-contract/contract`
is **not** in the list — it is a devDependency of the package, used only to
type its own tests. Node `>=26.1`.

## Deliberately not included

- **`Result` → ack / retry / dead-letter.** On this transport that is a
  **three-way** split, and the package owns none of it. `amqp-contract`'s own
  dispatch routes a modeled `RetryableError` / `NonRetryableError` against
  the queue's `retry` config. A `Defect` is **not** routed that way: it is
  nacked once, immediately, under its original routing key, never touching
  the retry budget — so a handler that wants "infrastructure comes back" must
  recover its own `Defect`s into a `RetryableError` explicitly, or an
  infrastructure failure is parked on the first attempt exactly like a
  permanent domain error. Note also that
  `retry: { mode: "ttl-backoff", maxRetries: 3 }` means **four** total
  attempts, not the three Temporal's `maximumAttempts: 3` names.
- **A publisher.** The starter runs a consumer; publishing is
  `@amqp-contract/client`'s job (the worked example's outbox publisher binds
  its own client through [`@btravstack/amqp-client`](/reference/amqp-client),
  from the same `AMQP_URL`, and
  [`@btravstack/outbox`](/reference/outbox) relays through it).
- **A context channel.** A handler reads nothing out of a context; what it
  needs, its provider declares.

## Testing

The package's own suite needs a Docker daemon: it runs against a real
RabbitMQ, because the retry and dead-letter routing it relies on is the
broker's behaviour, not something an in-memory fake could stand in for. The
broker is the one container `@btravstack/internal-test-infra/rabbitmq` starts
for the whole repository and every workspace reuses, and each test gets a vhost
of its own from `@amqp-contract/testing`'s `it` extension.
`amqp-runtime.spec.ts` covers the published info, the unreachable broker, the
environment binding, the unit boundary and its fork, and the drain;
`handler.spec.ts` composes a broadcast with two consumers of one publisher from
two pieces, pinning that both run and that each was built from the ports its
own provider declared rather than a record closing over both, and drives the
seeded fork through a piece and through the record arm. `handler.test-d.ts`
pins the composing form's
compile-time gates: a piece typed by its own key, an array covering every
declared key, a missing key refused and named, and a piece built for another
contract refused structurally.

`AmqpModule` automatically exports publicly available `Logger` and `HealthChecks`
ports, including whole-module re-exports and providers declared at the root.
It keeps private infrastructure hidden and business exports explicit.

## Broadcast subscriptions beside another runtime

Subscriptions require `@amqp-contract/worker >=3.0.1`, the worker's peer floor, for its public connectivity check and a bounded start-up against a silent broker, and `unthrown >=5.12.2` for that train's dependency closure.

`amqpSubscription(name, { contract, settings, inject?, sync })` imports a
scoped consumer resource without exporting a runtime. Compose it in an HTTP
root's `imports` for per-replica cache eviction. The settings port supplies
`url` and optionally `connectTimeoutMs` (default `5000`), which also bounds a
broker that never answers the handshake, as for the runtime. A failed
connection is the upstream `ConnectionError`; its `_tag`,
`@amqp-contract/ConnectionError`, is the code a production
`diagnosticPolicy({ codes })` lists to keep it named. `sync` receives the
services named by `inject` and returns one typed handler per contract consumer.
Handlers may return `void`, a synchronous `Result`, or an `AsyncResult`.

```ts
import { randomUUID } from "node:crypto";
import { defineContract, defineEventConsumer, defineEventPublisher, defineExchange, defineMessage, defineQueue } from "@amqp-contract/contract";
import { amqpSubscription } from "@btravstack/amqp-worker";
import { Port } from "@btravstack/di";
import { z } from "zod";

class SubscriptionSettings extends Port("SubscriptionSettings")<{
  readonly url: string;
}> {}

const changed = defineEventPublisher(
  defineExchange("entitlements"),
  defineMessage(z.object({ tenantId: z.string() })),
  { routingKey: "entitlements.changed" },
);
const queue = defineQueue(`eviction-${randomUUID()}`, {
  type: "classic", durable: false, exclusive: true, autoDelete: true,
  retry: { mode: "none" }, onPoison: "drop",
});
const evictionContract = defineContract({
  consumers: { changed: defineEventConsumer(changed, queue) },
});

declare const evict: (tenantId: string) => void;
const eviction = amqpSubscription("entitlements", {
  contract: evictionContract, settings: SubscriptionSettings,
  sync: () => ({ changed: ({ input }) => evict(input.payload.tenantId) }),
});
```

Provide `SubscriptionSettings` from deployment configuration, and import
`eviction` into the HTTP root. Every replica names a different queue, so each
receives every fact. Every consumed queue must be classic, exclusive,
auto-delete and non-durable, with `retry: { mode: "none" }` and no dead letter.
RPCs and empty subscriptions are refused at boot with
`InvalidAmqpSubscription`, whose `subscription` field names the resource.

Validated deliveries are acknowledged even when a handler refuses or defects.
The `amqp` / `subscription` observation carries the subscription and consumer
names and settles `error` for either failure. Poison payloads follow the
contract's explicit `onPoison: "drop"` policy and broker diagnostics are
observed. Loss is bounded by the application's cache TTL; durable work stays
with `AmqpModule`.

The resource closes its worker with the application scope, cancelling new
deliveries and awaiting in-flight handlers before releasing its connection.
The kernel's stop deadline bounds that wait. `amqp-subscription:<name>` is a
health contribution reporting broker connectivity; it does not detect a
server-cancelled consumer while the connection remains up.

## Runtime resource bindings

The worker accepts a normalized contract with physical deployment resources.
Its handler composition uses logical consumer/RPC keys, so a compatible bound
contract keeps the same handlers. Pass the same materialized topology to the
publisher client; preserve unmapped imported producer exchanges. Retry, parking
and RPC destinations belong to the bound topology rather than a global prefix.

Use `defineContractBinding` from `@amqp-contract/contract` (3.0.0-beta.12
or later) with explicit `exchanges` and `queues` maps. It preserves logical
consumer/RPC keys and schemas while materializing retry, parking and RPC
destinations. Pass its result as `AmqpModule`'s `contract` and reuse the logical
handler provider. Unmapped resources retain their original names.
Deployment uniqueness and tenant event admission remain separate.
