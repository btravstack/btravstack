---
title: "@btravstack/outbox"
description: The complete surface of @btravstack/outbox — outbox(), the OutboxStore, OutboxPublisher and OutboxTenants ports, the table it reads, the per-tenant claim and what it guarantees across replicas, the tenant sources, the lag health check, the memory and Prisma 8 stores, and OUTBOX_*.
---

<!-- doctest: group=order-amqp-worker -->
<!-- doctest: prelude
import { Env } from "@btravstack/config";
import { Clock, HealthChecks, runHealthChecks, runMain } from "@btravstack/core";
import { Module, Port, Provider } from "@btravstack/di";
import { OutboxPublisher, OutboxStore, OutboxTenants, configuredOutboxTenants, memoryOutboxStore, outbox, outboxRuntime, OutboxRuntime } from "@btravstack/outbox";
import { prismaOutboxStore, prismaOutboxTenants, type OutboxDatabase } from "@btravstack/outbox/prisma";
import { tenantListing } from "@btravstack/prisma/rls";
import { createFakeClock } from "@btravstack/testing";
import { OkAsync, TaggedError, type AsyncResult } from "unthrown";

// The stand-ins the fences below read: the application's database port, and a
// transport client of its own contract.
class OrderDatabase extends Port("ReferenceOrderDatabase")<
  OutboxDatabase<unknown> & { readonly runtime: unknown }
> {}
class Refused extends TaggedError("Refused") {}
class Broker extends Port("ReferenceBroker")<{
  readonly send: (topic: string, body: unknown) => AsyncResult<void, Refused>;
}> {}
-->

# @btravstack/outbox

> **Reference.** A complete, structured description of `@btravstack/outbox`:
> the relay that publishes the facts an application recorded in the same
> transaction as the rows they describe, the three ports it reads, the table it
> reads them from, and what its claim guarantees when several replicas run it.

## What is yours, and what is the relay's

The transactional outbox has two halves. **The write is yours**: the business
row and its outbox row commit in one transaction, spelled by your adapter at
the call — the framework never opens a transaction around a unit. **The relay
is this package's**: reading what is pending, publishing it in outbox order, marking
it published, backing off, and making replicas take turns on a tenant rather
than race for its rows.

Between the two sit the three ports the relay needs and cannot provide itself:

| Port              | What it answers                                                                                                                   | Who provides it                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `OutboxStore`     | `pending(tenantId, limit)`, `oldestPending(tenantIds)`, `claim(tenantId, limit, relay)` and `prune(tenantId, olderThanMs, limit)` | `prismaOutboxStore`, `memoryOutboxStore`, or your own adapter          |
| `OutboxPublisher` | `publish(message)` → `AsyncResult<void, PublishRefused>` — any tagged error                                                       | you: the transport, the contract and the payload's decoding            |
| `OutboxTenants`   | `list()` → `AsyncResult<readonly string[], OutboxTenantsUnavailable>` — every tenant served now, with any tagged error            | `configuredOutboxTenants`, `prismaOutboxTenants`, or a source of yours |

```ts
export const store = Provider(OutboxStore)({
  inject: { db: OrderDatabase },
  sync: ({ db }) => prismaOutboxStore(db, { schema: "orders" }),
});

export const publisher = Provider(OutboxPublisher)({
  inject: { broker: Broker },
  sync: ({ broker }) => ({
    publish: (message) =>
      broker.send(`${message.kind}.changed`, {
        // The key a subscriber deduplicates a re-delivery on.
        eventId: message.id,
        tenantId: message.tenantId,
        id: message.subjectId,
        occurredAt: message.occurredAt.toString(),
        payload: message.payload,
      }),
  }),
});

export const tenants = configuredOutboxTenants();
```

A root that leaves any of the three unprovided does not compile, naming the
port: a relay is never built with no store, no publisher, or nobody to serve.

A message is the row, as the relay reads it:

| Field        | What it is                                                                         |
| ------------ | ---------------------------------------------------------------------------------- |
| `id`         | the outbox sequence — the order a tenant's facts are published in                  |
| `tenantId`   | whose fact it is, and the unit the relay claims by                                 |
| `kind`       | which sort of thing changed                                                        |
| `subjectId`  | which one, and the key a reader compacts on                                        |
| `payload`    | your own encoding, handed to the publisher untouched — `null` is the **tombstone** |
| `occurredAt` | when the fact occurred, as a `Temporal.Instant`, preserving microseconds           |

## Standalone processes: `outboxRuntime(options)`

Use `outboxRuntime` with the same options and dependencies as `outbox` when
this process owns only the relay. Export its `OutboxRuntime` and the health
checks from the application root:

```ts
export const StandaloneRelay = Module("StandaloneRelay")({
  imports: [outboxRuntime()],
  provides: [
    Provider(OutboxStore)({ inject: {}, value: memoryOutboxStore() }),
    Provider(OutboxPublisher)({ inject: {}, value: { publish: () => OkAsync() } }),
    configuredOutboxTenants({ tenants: ["acme"] }),
  ],
  exports: [OutboxRuntime, HealthChecks],
});
await runMain(StandaloneRelay);
```

Replace those in-process providers with your database and publisher providers
in production. The runtime keeps the process alive without an application
timer. The kernel provides `/livez`, `/readyz` and `/healthz`, including the
outbox lag check. Kernel drain and probe configuration remains on `runMain`.

Polling begins at runtime startup. SIGTERM first withdraws readiness and waits
`preDrainDelayMs`; drain then stops new claims and prunes, wakes idle loops,
and waits for current claims until `drainTimeoutMs`. Each claim is a kernel
unit, so unfinished claims appear as abandoned in the drain report. The
signal stops waiting; it cannot cancel a publisher or database transaction.
Scope teardown still waits for claims before releasing their dependencies,
bounded by `stopTimeoutMs`. A publisher must bound its own transport calls.
Unexpected loop termination reaches the runtime's stopped channel; ordinary
store or publish failures retain the existing retry and lag-check behavior.

## `outbox(options)`

```ts
export const Relay = Module("Relay")({
  // What the three providers read, supplied by the root that imports this:
  // `Env` is the configured tenants'.
  needs: [OrderDatabase, Broker, Env],
  imports: [outbox({ maxLagMs: 30_000 })],
  provides: [store, publisher, tenants],
  exports: [HealthChecks],
});
```

The module **needs** `OutboxStore`, `OutboxPublisher`, `OutboxTenants` and `Env`, and exports
`HealthChecks`. The relay itself is a resourceful provider nothing resolves:
it starts as the graph builds — before the runtime accepts anything — and
stops when the application scope closes, after the runtime has drained and
before anything it depends on is released.

| Option             | Variable                    | Default    | What it is                                                                        |
| ------------------ | --------------------------- | ---------- | --------------------------------------------------------------------------------- |
| `pollMs`           | `OUTBOX_POLL_MS`            | `200`      | the sleep between sweeps that found nothing to do, `1` to `60_000`                |
| `maxLagMs`         | `OUTBOX_MAX_LAG_MS`         | `60_000`   | the oldest pending age the health check tolerates                                 |
| `retainMs`         | `OUTBOX_RETAIN_MS`          | `0` (kept) | how long a published row is kept before the relay deletes it; `false` pins it off |
| `concurrency`      | `OUTBOX_CONCURRENCY`        | `4`        | how many tenants claim or prune at once, at least `1`                             |
| `tenantsRefreshMs` | `OUTBOX_TENANTS_REFRESH_MS` | `10_000`   | how long before the relay asks `OutboxTenants` again, at least `1_000`            |

Each option **pins** its variable: given, the variable is not read. A blank or
malformed value is a `ConfigInvalid` naming the variable, so the process exits
`78` before anything is published.

## Whose facts it relays: `OutboxTenants`

The relay runs outside any unit, so there is no tenant to read off anything:
the tenants it serves are a port it declares, and the application answers it.
There is no default, deliberately — "whatever is in the table" is how one
deployment starts broadcasting another's facts off a shared database, so
sweeping every tenant is a decision a source states, never one the relay
makes. A source is also how relays are sharded: each answers its share.

**The relay asks when it starts, and again every `tenantsRefreshMs`.** Each
answer is the whole set:

- **A tenant that appears is served from that answer on**, in a loop of its
  own, under the same `concurrency` slots as every other. A tenant is never
  given two loops, however often it is named.
- **A tenant that has gone is served until a sweep finds nothing pending for
  it**, and then let go. A fact committed in the transaction that removed the
  tenant therefore still goes out; one the publisher keeps refusing keeps the
  tenant served, and on the lag check, for as long as it is refused. What
  stops with the tenant is everything else: later rows are not relayed, and
  its published rows are no longer pruned — erasing a departed tenant's rows
  is the application's operation.
- **A source that answers `Err`, or defects, changes nothing.** The tenants
  already known keep being served. The failure is an `outbox` / `tenants`
  error on `Observers`, the health check reports `the tenant source did not
  answer`, and the relay asks again after a back-off doubling from `pollMs`,
  never longer than the refresh interval. A relay whose source has not
  answered once yet serves nobody, and says so on `/healthz`.

The refresh has a floor of one second because a source is usually a query:
asked every poll, it would cost a listing five times a second per replica.
The interval is the longest a new tenant's first fact waits for a relay to
learn of it.

### `configuredOutboxTenants({ tenants? })`

The set as boot configuration: `OUTBOX_TENANTS`, comma-separated and
required, or the list pinned at the call, in which case the variable is not
read and a boot's typed `env` refuses it. A single-tenant application names
its one.

```ts
export const pinned = configuredOutboxTenants({ tenants: ["acme"] });
```

**Onboarding a tenant is then a configuration change and a rollout.** A
tenant missing from the list is not an error anywhere: its rows are written
and never published, and the health check — which asks only about the tenants
the relay serves — does not see them either. Add a tenant to `OUTBOX_TENANTS`
in the rollout before, or with, the one that lets it write.

### `prismaOutboxTenants(db, list)`

From `@btravstack/outbox/prisma`: the set read from the database, for an
application whose tenants are created while it runs. `list` is
[`tenantListing(…).list`](/reference/prisma#list-tenants-without-cross-tenant-row-access)
— a function answering tenant ids and no payload column — and every page of
it is read, resumed after each page's last id until one comes back empty. A
page the database refuses is the source's `Err`: a partial set is never
answered as the whole.

```ts
export const listing = tenantListing({
  schema: "orders",
  table: "outboxMessage",
  name: "outbox_tenants",
  owner: "tenant_listing_owner",
  role: "orders_app",
});

export const listed = Provider(OutboxTenants)({
  inject: { db: OrderDatabase },
  make: ({ db }) => listing.toAsync().map(({ list }) => prismaOutboxTenants(db, list)),
});
```

**The relay's role needs `EXECUTE` on that function and nothing else new** —
which the listing's own migration grants to `role`. It stays a role that owns
nothing and is `NOBYPASSRLS`, and it reads no other tenant's rows: every claim
still pins its tenant.

**Which table is listed decides what can be stranded.** Over the outbox table
a tenant is listed for as long as it has a row there, so none with a pending
fact is ever missing, whichever relay asks and whenever it booted; the listing
reads that table's tenant column end to end on every refresh, so its cost
follows the rows kept — bound it with `retainMs`, or raise `tenantsRefreshMs`.
Over the application's own tenant table it is one row per tenant, and a tenant
deleted from it while a fact is pending is served only by the relays that
already knew it: one that boots afterwards never learns of it.

**The tenant count is now the data's.** What it cannot become is the pool's:
`concurrency` bounds the claims held at once whatever the count, and tenants
beyond it wait their turn, so a longer list stretches the time between a
tenant's sweeps rather than the connections held. The health check still
reads each served tenant in turn on its one connection.

## The loop

Each tenant has its own loop and claims at most 32 of its oldest pending
messages per sweep. At most `concurrency` tenants are claimed or pruned at
once; the others wait for a slot, in the order they asked for one:

- **They are published in outbox order, and a refusal stops the batch.** An
  `Err` from `publish` — or a defect — leaves that message and everything after
  it pending, because publishing the rest would let a later fact about a
  subject overtake the one still waiting.
- **Each tenant keeps its own schedule.** A failed sweep backs that tenant off,
  doubling from `pollMs` up to 30 seconds, and a clean one resets it; a full
  batch makes it due again at once, so a backlog drains at the publisher's
  speed rather than 32 messages per poll. One tenant's refused message slows
  no other tenant.
- **A slot is held for one batch, then handed on.** A freed slot goes to the
  tenant that has waited longest, so a tenant draining a backlog queues behind
  the others between batches rather than taking the slot straight back, and
  every tenant is served. What holds a slot is a publish in flight: a publish
  that never settles holds it for good, and `concurrency` of them hold every
  tenant. A publisher whose transport can hang therefore answers `Err` on a
  timeout of its own — the relay cannot cancel a publish it does not own.
- **The sleep is the injected `Clock`'s, aborted on stop**, and so is the wait
  for a slot, so `release` returns as soon as the batches in flight have, an
  idle relay never holds the process open, and a test drives the loop with
  `createFakeClock`. `start` seeds the clock from its `clock` option; a bare
  `Module.scoped` graph provides it:

```ts
const clock = createFakeClock();
const memory = memoryOutboxStore(clock);
memory.append({ tenantId: "acme", kind: "order", subjectId: "o-1", payload: null });

const Tested = Module("Tested")({
  imports: [outbox()],
  provides: [
    configuredOutboxTenants({ tenants: ["acme"] }),
    Provider(Env)({ inject: {}, value: {} }),
    Provider(Clock)({ inject: {}, value: clock }),
    Provider(OutboxStore)({ inject: {}, value: memory }),
    Provider(OutboxPublisher)({ inject: {}, value: { publish: () => OkAsync() } }),
  ],
  exports: [HealthChecks],
});

export const swept = Module.scoped(Tested, () =>
  clock.advance(0).flatMap(() => memory.pending("acme", 10)),
);
```

### A message that will never go out

**Head-of-line blocking is the price of a tenant's order.** A payload the
contract rejects, a `kind` the publisher cannot decode, a downstream that
refuses for good: each is an `Err` on every attempt, retried with back-off
forever, and every later fact of that tenant waits behind it. The lag check is
what reports it.

**The terminal lever is the publisher's**, because only the publisher knows
which of its refusals are final. For one that is, record the message wherever
the application keeps its dead letters and answer `Ok`: the relay marks it
published and the tenant moves on. The cost is stated: the later facts about
that subject now go out without it — a subscriber can see an update for a
create it never received, or a tombstone for nothing — so the dead letter is
where it is replayed from, deliberately, by someone who knows what it was.
[Publish a message](/how-to/publish-a-message#a-message-that-will-never-go-out)
shows the shape.

**There is no attempt counter and no parked column.** A count-based skip parks
a message for having failed N times, not for being unpublishable: a broker
down for N back-offs parks a create, and the tombstone behind it — now at the
head of the queue — goes out first, with nothing to say so. And the table is
the application's, declared in its own contract, so a counter and a parking
column would be a schema change for every adopter, to give the relay a
judgement only the publisher can make.

## The claim, and what it guarantees

**Delivery is at-least-once.** A relay that crashes between a publish and the
commit of its mark publishes that message again on the next claim, and so does
a relay whose claiming session the database ends mid-batch, so a subscriber
must tolerate a repeat. **Put the message's `id` on the wire and
deduplicate on it**: it is the one value that names a single fact. `subjectId`
names a subject with many facts, and `occurredAt` is shared by every fact one
transaction writes at one `now()`.

**What the claim rules out is the other source of repeats: replicas racing.**
One relay holds a tenant **while its claiming session lives**, and every other
relay that reaches the tenant meanwhile **skips it** rather than waiting. So:

- N replicas sweeping one table take turns rather than race for a tenant's
  rows — the duplicate rate does not grow with the replica count, and a repeat
  comes only from a lost session or a crash, deduplicated like any other;
- no two batches of one tenant are ever in flight together, so a tenant's
  committed facts go out in outbox order;
- throughput scales across tenants, not within one.

**Outbox order is not commit order.** An id is allocated when the row is
inserted, so a transaction can hold id 1 open while another commits id 2; the
relay sees only id 2, and publishes it first. No claim can order a row nobody
can see yet. Per-subject order holds where the subject's writes conflict on
the subject's own row and the outbox row is written **after** the statement
that takes it — the second writer cannot take its outbox id until the first
has committed. Write a create's outbox row after the insert, and a tombstone
after the delete; that is how the example's repository is spelled.

`claim(tenantId, limit, relay)` is that contract, and it is what an adapter of
your own must keep: claim the tenant or skip it, hand the batch to `relay`,
mark published exactly the ids `relay` answers, and release the claim — marking
nothing if `relay` defects.

## `prismaOutboxStore(db, { schema?, table?, columns?, tenantSetting? })`

From `@btravstack/outbox/prisma`, which is the only entry point that needs
`@prisma/orm-postgres`. It takes your Prisma 8 client — anything with the raw
lane and `transaction` — and reads the table in raw SQL:

| Option          | Default         | What it is                                                                                |
| --------------- | --------------- | ----------------------------------------------------------------------------------------- |
| `schema`        | `public`        | the namespace your model is declared in                                                   |
| `table`         | `outboxMessage` | the table Prisma maps the model to — a model named `OutboxMessage`                        |
| `columns`       | the field names | each column's physical name, for a model mapped with `@map` (`{ tenantId: "tenant_id" }`) |
| `tenantSetting` | `app.tenant_id` | the run-time setting each tenant's reads and marks are pinned to, which a policy reads    |

**Every claim pins its tenant before it reads.** The claim's first statement
takes the lock, lifts the idle timeout and runs `set_config(tenantSetting,
tenant, true)` — transaction-local, as `@btravstack/prisma/rls`'s
`tenantPinned` is — so a row-level-security policy reading
`current_setting('app.tenant_id', true)` admits that tenant's rows to the read
and the mark, and no connection goes back to the pool still pinned. A
`pending` read pins the same way, and the health check pins once per tenant on
one connection, since no single statement can see two tenants under a policy.
On a table without row security the pin changes nothing.

**The claim is `pg_try_advisory_xact_lock`, per tenant, taken by the
transaction that reads, publishes and marks the batch.** A relay that does not
get the lock skips the tenant. The lock dies with the transaction, so a relay
that crashes frees it with its connection, and a mark that never commits
leaves its rows pending rather than lost.

**Each claim holds one pooled connection for its whole batch**, inside a
transaction, and that is what `concurrency` bounds: at most that many of the
pool's connections are the relay's. Prisma 8 builds a client's pool from its
URL with `pg`'s default of ten connections, and no option to raise it, so the
default of `4` leaves six to a publisher that writes to the same database and
to the requests and health checks sharing the process. Raise it only with the
pool. To take the relay off the application's pool altogether, hand
`prismaOutboxStore` a client of its own — it takes any client, so a second
`prismaDatabase` module over the same `DATABASE_URL` gives the relay its own
ten connections, at the cost of ten more on the server.

**The claim lifts `idle_in_transaction_session_timeout` for its own
transaction**, since it sits idle while the publisher works and a configured
timeout would otherwise end the session — and free the lock — mid-batch. A
session ended any other way (a terminated backend, a failover) still frees the
lock while the relay publishes, and another relay may then publish the same
rows: that is the "while its claiming session lives" above, and the reason to
deduplicate on the id.

### The table

Declare the model in your own contract — Prisma 8 has no way for a package to
contribute one — beside the rows whose facts it records, and plan the
migration as you would any other:

```prisma
namespace orders {
  model OutboxMessage {
    id          BigInt             @id @default(autoincrement())
    tenantId    String
    kind        String
    subjectId   String
    payload     String?
    occurredAt  TimestamptzString  @default(now())
    publishedAt TimestamptzString?

    @@index([tenantId, id], where: sql`"publishedAt" IS NULL`, name: "outboxMessage_pending")
  }
}
```

The index is what the relay reads on every poll — one tenant's pending rows,
in `id` order. It is partial, so it stays the size of the backlog rather than
of the table; without it a poll scans every row the table ever kept.

`occurredAt` is read through `to_json`, so `Timestamptz` works as well as
`TimestamptzString`, including a Prisma Temporal timestamptz codec. Both return
`Temporal.Instant` from the store, with PostgreSQL's microseconds intact.

The instants are Node 26's native `Temporal`; no polyfill is installed. When
migrating a publisher from `Date`, replace `occurredAt.toISOString()` with
`occurredAt.toString()` and `occurredAt.getTime()` with
`occurredAt.epochMilliseconds` only where the receiving API requires
millisecond precision.

**Row security is supported, and opted into in the contract alone.** Every
read and mark the store issues is pinned to its tenant, so the model may carry
`@@rls` with the same policy your tenant-owned models have:

```prisma
  model OutboxMessage {
    // … the fields above …
    @@rls
  }

  policy_all outbox_tenant_isolation {
    target    = OutboxMessage
    using     = sql`"tenantId" = current_setting('app.tenant_id', true)`
    withCheck = sql`"tenantId" = current_setting('app.tenant_id', true)`
  }
```

Adopting it on an existing table is that edit, then `prisma migration plan` and
`db migrate` like any change — the plan is `ENABLE ROW LEVEL SECURITY` and
`CREATE POLICY`, both additive. Three things must already hold, and each fails
quietly if it does not: every writer of the table writes inside a pinned
transaction (the row your adapter writes beside the business row already is,
if that transaction is `tenantPinned`); the relay connects as a role that owns
nothing and is `NOBYPASSRLS` — Prisma 8 cannot express `FORCE`, so the owner
bypasses the policy; and the policy reads the setting `tenantSetting` names. A
relay whose policy reads a different setting is handed nothing and reports
nothing pending, which looks exactly like an empty outbox.

**`id` is a `BigInt`, not an `Int`.** An `int4` sequence stops at 2^31 − 1 —
under a month at a thousand facts a second. The store reads it through
`pg/int8@1` and hands the port a `number`, refusing as a defect an id past
2^53 (some 285,000 years at that rate) rather than rounding it onto another
row's. A table created with an `Int` id needs its column **and** its sequence
widened: `ALTER COLUMN … TYPE int8` leaves a `SERIAL`'s sequence `AS integer`,
still stopping at 2^31 − 1, which is why the example's widening migration
alters the sequence beside the column.

Writing a row is your adapter's, inside the transaction it already opens:

<!-- doctest: skip — a model's ORM accessor is typed by the application's emitted contract, which this page does not have -->

```ts
await tx.orm.orders.OutboxMessage.create({
  tenantId,
  kind: "order",
  subjectId: order.id,
  payload: JSON.stringify({ quantity: order.quantity }),
});
```

The store's queries filter on `tenantId` and `publishedAt IS NULL` and order by
`id`; the index for that is your migration's, as [the table](#the-table) shows.

### Retention

**The outbox is delivery state, not a log**: a published row has done its job,
and it may carry data that has to be erasable. With `retainMs` (or
`OUTBOX_RETAIN_MS`) set, the relay deletes each tenant's rows published longer
ago than that — after a sweep that did not come back full, so a tenant with a
backlog publishes first while one whose publisher refuses a message is still
pruned — once a minute, a thousand rows at a time. While a batch comes back
full the next is due a second later, so a long history drains steadily between
sweeps, new facts keep going out, and a busy tenant's publishes are outpaced. Each batch is an `outbox` / `prune` operation on
`Observers`. Unset, or `0`, keeps them: a deployment that keeps the log changes
nothing.

It runs through the store's `prune(tenantId, olderThanMs, limit)`, pinned
to the tenant like every other read, so a table under `@@rls` is pruned by the
same non-owner role that relays it. A prune takes the tenant's lock as a claim
does and skips a tenant another relay holds, so no two deletes of a tenant
overlap, and none runs while it is being claimed. It runs in the same slot as
the sweep before it, so it counts against `concurrency` like a claim: a
prune holds a pooled connection too. The cadence is each relay's
own: N replicas delete up to N batches per interval, one after another. A row's age counts from
when it was marked — `clock_timestamp()`, not the claim's transaction start —
and is measured on that same database clock, so neither a slow publish nor a
host clock's skew ages a row early. A log you want to keep is your subscriber's, which already holds every
fact; erasing one subject's rows on request is a different operation, and stays
yours.

## `memoryOutboxStore(clock?)`

The in-process store, for tests and for in-memory adapters. `append(message)`
is its write half — there is no transaction to write inside — stamping the next
id and the clock's time as an instant. Pass `occurredAt: Temporal.Instant`
to retain an explicitly supplied timestamp, including microseconds. Otherwise
the supplied clock's `now()` is the timestamp, at that clock's precision.
The oldest-pending read compares timestamps independently of append order;
delivery remains ordered by id. The claim is a per-tenant flag, so two relays
over one instance behave as two replicas over one table do.

## The health check

`outbox()` contributes one member to `HealthChecks`, named `outbox`: it reads
every served tenant's oldest pending time in **one** `oldestPending` call, on
one connection — never a connection per tenant, which would queue the pool
behind the probe — and
reports **unhealthy** once that time is older than `maxLagMs`. The reason is
a fixed sentence, `the oldest pending message is older than the allowed lag`:
`/healthz` names no tenant. Which tenants are behind, and by how much, goes to
`Observers` — one `component: "outbox"`, `name: "health"` error per tenant,
carrying the details `btravstack.tenant_id` and `btravstack.outbox.lag_ms`.
The tenants asked about are the ones the relay serves at that moment — a
tenant its source no longer lists included, until its outbox has drained. The
check also reports **unhealthy** while the source's last answer was a failure,
as `the tenant source did not answer`: the tenants already known are still
relayed, and a new one is not. It
reports lag rather than reachability because the failure an operator needs to
see is a publisher refusing one message forever — the store answers, the
table is fine, and one tenant's outbox has stopped moving. Like every health
check here it is `/healthz`'s and never gates `/readyz`.

```ts
export const report = Module.scoped(Tested, (ctx) => runHealthChecks(ctx.get(HealthChecks)));
```

## What it reports

Every listing, claim, publish and prune is an `Observers` operation; the module
holds no logger. With `@btravstack/observability` composed:

| Signal   | Name                                                                                                                  | Attributes                                                                          |
| -------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| span     | `outbox.publish`                                                                                                      | `kind`, `btravstack.tenant_id`, `btravstack.outbox.id`, `btravstack.outbox.subject` |
| counter  | `btravstack.outbox.operations`                                                                                        | `{ operation, kind?, outcome }` — `publish`, `claim`, `prune` or `tenants`          |
| log line | `"outbox.publish failed"` / `"outbox.claim failed"` / `"outbox.prune failed"` / `"outbox.tenants failed"`, at `error` | the attributes and details, with the failure as the cause                           |

A listing, a claim or a prune opens **no span** — one per tenant per poll would bury the publishes —
and a success writes no line. The relay runs outside any unit, so its publish
span is not part of the request that wrote the row; the trace id that request
ran under crosses as data instead — the adapter writes it into the payload and
the publisher puts it on the wire, as
[Publish a message](/how-to/publish-a-message#carry-the-trace-id-to-the-subscriber)
shows. The tenant is a **detail**, like the id and the subject — on the span
and the error line, never a counter's dimension: the set comes from a source,
so nothing bounds how many there are.

## What it deliberately does not do

- **Exactly-once.** No outbox can, without the broker joining the database's
  transaction.
- **Choose a transport.** `OutboxPublisher` is the seam; an AMQP client, a
  webhook and a Kafka producer are three providers of it.
- **Write the row.** The transaction is your adapter's, by the rule that keeps
  commit boundaries off the unit.
- **A second store.** `@btravstack/prisma` is the only persistence starter, and
  this store is the only one shipped over it.
- **Archive published rows.** The subscriber's store is the archive; retention
  only deletes.
