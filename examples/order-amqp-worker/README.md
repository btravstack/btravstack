# `@btravstack/core` example: the order broadcast worker

**What AMQP is for: telling everyone what happened.** This deployment
broadcasts a **change stream** — every write to an order, as a fact on the
wire — and it gets those facts out without ever letting "the order committed"
and "the event was sent" disagree: the **transactional outbox** pattern, end
to end.
The consuming half is served by
[`@btravstack/amqp-worker`](../../packages/amqp-worker) the way `order-api` is
served by `@btravstack/http-server`; the contract lives in
[`order-amqp-contract`](../order-amqp-contract), because another service
binding its own queue to the `orders` exchange needs it and needs none of this.

```text
src/slices/notifications/handler.ts   the notifier: orderNotifications, one piece on the "orderNotifications" consumer, built by AmqpHandler from Logger, Mailer and Storage — stores the invoice, presigns it, mails the link
src/slices/notifications/module.ts    NotificationsSlice — provides the piece, exports only it
src/slices/audit/handler.ts           the auditor: orderAudit, one piece on the "orderAudit" consumer, built by AmqpHandler from Logger
src/slices/audit/module.ts            AuditSlice — same shape as NotificationsSlice
src/message-unit.ts    MessageUnitModule — forked per delivery, seeded with the validated message; Tenant from the envelope
src/outbox-publisher.ts   what publishing an outbox row means: orderAmqpClient (a resourceful TypedAmqpClient) and orderPublisher, the OutboxPublisher @btravstack/outbox relays through
src/module.ts          orderHandlers = AmqpHandlers(orderContract)([orderNotifications, orderAudit]); OrderAmqpWorker — the composition root, an AmqpModule importing both slices, observability({ sink: logSink }) and outbox(), a constant; logSink — one pino instance for the process
src/main.ts            the process: runMain(OrderAmqpWorker), with the kernel's events on the same pino sink
src/__tests__/test-fixtures.ts   boot / serve / tapped / writer, as Vitest fixtures, against a real RabbitMQ — boot and tapped from @btravstack/testing
```

## Two subscribers, not one

This deployment is a modulith of **two** slices, `NotificationsSlice` and
`AuditSlice`, each draining its own queue off the one `orders` exchange
(`order-notifications`, `order-audit` — its own retry budget, its own
dead-letter parking). `defineContract` accepts two consumers of one
publisher because that is what a broadcast IS: neither subscriber knows the
other exists, and one slow reader cannot stall the other. `orderHandlers =
AmqpHandlers(orderContract)([orderNotifications, orderAudit])` composes the
two pieces into the one handlers record the starter needs — keyed by the
contract's own consumer names, so a consumer with no piece is a compile
error and two pieces claiming one consumer are di's duplicate-provider
defect at build.

**Neither slice owns a vertical.** Unlike `order-api`'s `OrdersSlice` /
`CustomersSlice`, which each import their own application-plus-persistence
pair, `NotificationsSlice` and `AuditSlice` import nothing: no domain, no
repository. That is the honest shape for this transport, not a weaker
version of the HTTP one — a subscriber reacts to a fact somebody else already
committed, so it has no business the way a controller handling a command
does. What each slice still declares for itself is the **ports its own
handler calls** — `Logger`, here, for both, but nothing stops one subscriber
from needing a service the other has no reason to know about. Both also
declare `unit: { tenant: Tenant }` and read `context.unit.tenant`, which
`MessageUnitModule` claimed once from the envelope they are already handed.

`OrderPersistenceModule` in the root's own `imports` belongs to the
**relay**, the publishing half, not to either subscriber: the `OutboxStore` it
claims from, and the one Prisma client behind it. The orders vertical is in
neither — nothing here places an order off a message.

A wiring rule worth stating because the reason isn't obvious: `orderHandlers`'s
pieces are the composed provider's `deps`, and di's `flatten` discovers
providers only from a module's `imports` and `provides` — never from a
provider's own `deps`. So the root **must** import both `NotificationsSlice`
and `AuditSlice`, even though nothing in the root ever names
`orderNotifications` or `orderAudit` directly. But `AmqpHandlers` itself
declares each piece's port as one of its own `deps`, so dropping either import
leaves that port an unmet need of the root, and `start` refuses it under
`pnpm typecheck`, naming the exact port — a compile error, not a runtime
surprise.

## The pattern, in three places

**The write** is `OrderRepository.save` in `order-infrastructure`: the order
row and its `OutboxMessage` row commit in one `db.transaction`. There is no
"publish after save" call to forget, and no window where the order exists but
the fact of it is lost — the failure mode the naive `save(); publish();`
sequence carries by construction.

**The relay** is [`@btravstack/outbox`](../../packages/outbox)'s `outbox()`:
claim each tenant's pending rows in commit order, hand each to
`src/outbox-publisher.ts`'s `orderPublisher` — `publish("orderChanged", …)` to
the `orders` exchange — and mark what the broker confirmed. It is deliberately
**at-least-once**: a crash between publish and mark re-publishes on the next
claim, a broker outage leaves rows pending and the sweep after the outage
drains them. What is never possible is the inverse — a committed order whose
event evaporated — and what the claim rules out is the other source of
repeats: a tenant is published by one replica while its claiming session
lives, so replicas take turns rather than race. Each tenant's committed facts go out in outbox order; an
order's own facts stay in order because each write about it conflicts on its
row, and `eventId` — the outbox row's id — is what a subscriber deduplicates a
re-delivery on.

**The two subscribers** are one plain function each, on the contract's
`order-notifications` and `order-audit` queues, each reacting to the same
fact its own way. Neither is the interesting part: a broadcast's publisher
does not know either exists, and the spec proves that by binding a _third_,
_foreign_ queue to the same exchange and receiving the same event too.

## Everything is a provider

`@btravstack/amqp-worker`'s starter needs one thing from the application: its
**handlers, as a service**. This deployment builds that record from two
pieces rather than one function. `src/slices/notifications/handler.ts` is one
call — `AmqpHandler(orderContract, "orderNotifications")({ inject: { logger: Logger }, sync: … })` — di's own `Provider(port)` on a port minted from the contract key,
typed for that one consumer's message; `src/slices/audit/handler.ts` is the
same shape for `"orderAudit"`. Neither declares a port class or a name: the
contract key IS the port's name, and each piece closes over only what its own
handler calls — both take `Logger` here, but nothing ties one subscriber's
dependencies to the other's. `src/module.ts` composes them —
`orderHandlers = AmqpHandlers(orderContract)([orderNotifications,
orderAudit])` — into the one handlers record `AmqpModule` takes: keyed by the
contract's consumer names, so a consumer with no piece is a compile error and
two pieces claiming one key are di's duplicate-provider defect at build. The
composition root is `AmqpModule("OrderAmqpWorker")({ contract: orderContract,
handlers: orderHandlers, imports, provides, exports })` — a `Module(...)` that
also takes the handlers provider: under the hood it imports the starter (the
runtime on `AmqpRuntime` and the broker on `AmqpConfig`), provides `orderHandlers`, and
exports `AmqpRuntime` for `start` to resolve. Its `imports` also names
`NotificationsSlice` and `AuditSlice` themselves — not just their handlers —
because that is the only way di's `flatten` discovers the two pieces at all
(see "Two subscribers, not one" above). It also imports
`observability()`, the starter that provides the `Logger` every subscriber
writes to — `LOG_LEVEL` from the environment, one pino line per call through
`@btravstack/observability/pino`'s `pinoSink` (`logSink`, shared with
`main.ts`'s kernel events so the process writes one stream), and every
consumer line carrying its own delivery's unit. There is no `needs`, no
`context.ctx.get(...)`, and no port declared here over `RuntimePort` — the
package ships it.

The **relay** is a provider too, a resourceful one, and it is
`@btravstack/outbox`'s: `outbox()` acquires it as the graph builds — over the
`OutboxStore` `OrderPersistenceModule` provides, the `OutboxPublisher` this
deployment provides and the `OutboxTenants` that `configuredOutboxTenants()`
answers from `OUTBOX_TENANTS`, reading `OUTBOX_POLL_MS` itself — and
releases it when the application scope closes. It contributes an `outbox`
health check, unhealthy once a tenant's oldest pending row is older than
`OUTBOX_MAX_LAG_MS`, and reports every claim and publish to `Observers`.
What this deployment writes is the half the package cannot: the
`OrderAmqpClient` port bound through `@btravstack/amqp-client`'s module, and
`orderPublisher`, which turns an outbox row into the contract's envelope.
The client module reads `AMQP_URL` and `AMQP_CONNECT_TIMEOUT_MS` itself, as the
worker does, so the publisher and consumer use the same broker over separate
connections; it contributes an `amqp-client:OrderAmqpClient` health check.

That ordering is worth stating. The relay now starts **before** the consumer —
as the graph builds, where a broker it cannot reach fails startup, as it
always did — and stops **after** it, when the scope closes rather than inside
the runtime's `stop`, and before the client it publishes through, which di
releases in reverse order of acquisition. That is fine: the client holds its own lease, so
the consumer's close does not pull the connection from under it, and pending
rows published during the drain window are safer out than abandoned to the
next boot. `drain` stays the consumer's alone — draining means "stop taking new
work", and the relay's work is outbound.

Configuration is read inside the graph, so the composition root is a
**constant**: `main.ts` is `await runMain(OrderAmqpWorker, { onEvent })`, and the specs boot
the same value with `env: { AMQP_URL: <this test's vhost>, DATABASE_URL,
OUTBOX_POLL_MS: "25", OUTBOX_TENANTS: <this test's tenant> }`.
The compile-time half (`src/needs-gate.test-d.ts`) also pins that a **slice
does not shield its own pieces' ports**: both slices composed into a root
without `observability()` still owe `Logger` at `start`, because
`AmqpHandler(contract, key)` declares the real ports its `sync` call names.
Composition shields a piece's deps from the root; being inside a slice shields
nothing. It pins that `start` finds the
runtime; a root cannot forget `orderHandlers`, since `AmqpModule` requires
them.

## The environment

| Variable             | Default                 | What it is                                                     |
| -------------------- | ----------------------- | -------------------------------------------------------------- |
| `AMQP_URL`           | `amqp://127.0.0.1:5672` | the broker: the consumer (`AmqpConfig`) and the relay's client |
| `PROBE_PORT`         | `9000`                  | `/livez` / `/readyz`                                           |
| `OUTBOX_POLL_MS`     | `200`                   | the relay's idle sleep (`outbox()`)                            |
| `OUTBOX_TENANTS`     | _(required)_            | the tenants the relay sweeps (`configuredOutboxTenants()`)     |
| `OUTBOX_MAX_LAG_MS`  | `60000`                 | the oldest pending age the `outbox` health check tolerates     |
| `OUTBOX_CONCURRENCY` | `4`                     | how many tenants the relay claims at once                      |
| `DATABASE_URL`       | _(required)_            | the orders database (`DatabaseConfig`)                         |
| `LOG_LEVEL`          | `info`                  | the `Logger`'s floor (`LoggerConfig`)                          |

`pnpm deploy:invoice-retention` is the release step beside the worker: it
reads the same `STORAGE_S3_*` variables and installs the bucket's lifecycle
rule expiring `invoices/` after `INVOICE_RETENTION_DAYS`, the window the
notifier treats an absent invoice as still on its way within. `pnpm dev` runs
it first.

`OUTBOX_POLL_MS=0` is rejected at boot — a relay that never sleeps is a busy
loop — and so is anything above `60000`. A bad value, or an empty one, is a
`ConfigInvalid` the kernel reports itself: a `startFailed` event naming the
variable, and exit code 78 (`EX_CONFIG`) under `runMain`. `PROBE_PORT` is the
kernel's own, read the same way.

## Running the specs

The suite runs against a **real RabbitMQ** in a testcontainer (Docker
required): a write placed through the application's own `PlaceOrder` crosses
the outbox, the broker and the queue, and comes back as the notifier's own
notification — commit order preserved, outbox drained, a cancellation
arriving as a tombstone behind its placement, one event landing on both
subscribers' queues, and the same event delivered to a subscriber this
contract never heard of, on a third, foreign queue. The notifier's mail is
read back out of the shared Mailpit, and its presigned link is followed with
a bare `fetch` to the invoice it stored on the shared RustFS. A withdrawal
that overtakes its placement's invoice is redelivered rather than answered; one
for an order past the store's retention goes out without a link; and an old
order's withdrawal never links the invoice of an order placed since under the
same id.

```bash
pnpm --filter @btravstack/example-order-amqp-worker test        # broadcast e2e
pnpm --filter @btravstack/example-order-amqp-worker typecheck   # the needs gate
```

The suite needs a **Docker daemon**: a RabbitMQ, a PostgreSQL, a Mailpit and
an S3-compatible RustFS, all shared by the whole repository ([`internal/test-infra`](../../internal/test-infra/README.md)).
Nothing is started per workspace and nothing is cleaned up between tests — each
test gets a **vhost** of its own from `@amqp-contract/testing`'s `it` extension
and a **tenant** of its own on the one migrated database.

Tenancy crosses the broker here, which the other two deployments do not have to
do: a broadcast leaves the process. The **contract** carries it — `tenantId` is
a field on the envelope — so the publisher reads it off the outbox row, puts it on
the event, and the worker seeds the per-delivery fork with that very message.
`MessageUnitModule` turns it into `Tenant` once, and both handlers read it off
`context.unit` rather than destructuring the payload again.
`@btravstack/amqp-worker` knows nothing about tenants; there is nothing to configure
and nothing to hook.

The relay is told which tenants it serves — its `OutboxTenants` port, answered
here from `OUTBOX_TENANTS` — and that is the case that shows why ambient
context would not have been enough anyway: a background sweep has no delivery
behind it, so there is nothing to read a tenant from — and "whatever is in the
table" is how one deployment starts broadcasting another's facts.

Serving fixtures use a 15s `AMQP_CONNECT_TIMEOUT_MS` for cold quorum topology
under the full gate's concurrency and propagate startup errors before a test
waits for delivery. The production default remains 5s; delivery waits retain
their own budgets.

The fixtures are [`@btravstack/testing`](../../packages/testing)'s: `serve`
boots the worker against the test's own vhost through the `boot` fixture, so
it is stopped when the test ends, and `tapped` hands back the very
`OutboxStore` and Prisma client the running app was built with. `writer` composes
a scope over that client for the test's own tenant — `tenantOf` plus
`OrderTenantPersistence` plus the orders vertical, the shape a unit module
has — so the writer the spec places orders through commits to the very rows
the relay sweeps. Neither subscriber's own lines need a tap: the fixture composes the
root's shape with `observability({ sink })`, so what each one said arrives as
`Line` values and the assertions read `{ message, orderId, quantity }` rather
than a formatted sentence.

## What this deployment deliberately is not

It is not a command queue. Nothing here asks a worker to _do_ anything — the
event is past tense, the publisher does not address a consumer, and removing
the notifier would inconvenience nobody but the notifier's users. When the
journey needs an owner — steps in order, compensation on failure — that is
orchestration, and it lives in [`order-temporal-worker`](../order-temporal-worker).
