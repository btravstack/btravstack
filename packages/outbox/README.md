# @btravstack/outbox

> The transactional outbox relay for [`@btravstack/core`](../core): a poll loop
> that publishes committed facts in outbox order, a per-tenant
> claim so replicas take turns rather than race for the same rows, a tenant
> source it asks again as tenants come and go, and a Prisma 8 store.

📖 **[Documentation](https://btravstack.github.io/btravstack/reference/outbox)** ·
[API Reference](https://btravstack.github.io/btravstack/api/outbox/)

```sh
pnpm add @btravstack/outbox @btravstack/core @btravstack/config @btravstack/di unthrown
```

`@prisma/orm-postgres` is an optional peer, needed only if you compose the
Prisma store from `@btravstack/outbox/prisma`. Node `>=26.1`.

Occurrence timestamps are `Temporal.Instant`, preserving database microseconds
through reads and publication. Serialize them with `toString()`; use
`epochMilliseconds` where a millisecond-only integration requires it.

## A worked example

<!-- doctest: group=order-amqp-worker -->
<!-- doctest: prelude
import { Module, Port, Provider } from "@btravstack/di";
import type { OutboxDatabase } from "@btravstack/outbox/prisma";
import { TaggedError, type AsyncResult } from "unthrown";

// The application's own halves, declared here so this sample stands on the
// published packages alone: its database port, from `prismaDatabase`, and a
// transport client of its own contract.
class OrderDatabase extends Port("ReadmeOrderDatabase")<OutboxDatabase<unknown>> {}
class Refused extends TaggedError("Refused") {}
class Broker extends Port("ReadmeBroker")<{
  readonly send: (topic: string, body: unknown) => AsyncResult<void, Refused>;
}> {}
declare const BrokerModule: Module<Broker, never, never>;
declare const OrderPersistenceModule: Module<OrderDatabase, never, never>;
-->

The application writes its outbox row in the same transaction as the row it
describes — that stays its own. What it provides the relay is where the table
is, what publishing a row means, and whose facts to relay:

```ts
import {
  OutboxPublisher,
  OutboxStore,
  configuredOutboxTenants,
  outbox,
} from "@btravstack/outbox";
import { prismaOutboxStore } from "@btravstack/outbox/prisma";

const store = Provider(OutboxStore)({
  inject: { db: OrderDatabase },
  sync: ({ db }) => prismaOutboxStore(db, { schema: "orders" }),
});

const publisher = Provider(OutboxPublisher)({
  inject: { broker: Broker },
  sync: ({ broker }) => ({
    publish: (message) =>
      broker.send(`${message.kind}.changed`, {
        eventId: message.id,
        tenantId: message.tenantId,
        id: message.subjectId,
        payload: message.payload === null ? null : JSON.parse(message.payload),
      }),
  }),
});

export const Relay = Module("Relay")({
  imports: [OrderPersistenceModule, BrokerModule, outbox()],
  // The tenants `OUTBOX_TENANTS` names; a root that provides no
  // `OutboxTenants` does not compile.
  provides: [store, publisher, configuredOutboxTenants()],
  exports: [],
});
```

## Tenants created at run time

`configuredOutboxTenants()` fixes the set at boot. An application whose tenants
are created while it runs answers the same `OutboxTenants` port from the
database, with `@btravstack/outbox/prisma`'s `prismaOutboxTenants` over a
[`tenantListing`](https://btravstack.github.io/btravstack/reference/prisma#list-tenants-without-cross-tenant-row-access)
— a tenant-id-only query whose `EXECUTE` grant is the one privilege the relay's
role gains. The relay asks again every `OUTBOX_TENANTS_REFRESH_MS`: a new
tenant is served without a rollout, one that has gone is served until its
outbox has drained, and a source that fails stops nothing already known.
[Serve tenants created at run time](https://btravstack.github.io/btravstack/how-to/publish-a-message#serve-tenants-created-at-run-time)
is the walk-through.

## A standalone relay process

Use `outboxRuntime()` in place of `outbox()` and export `OutboxRuntime` and
`HealthChecks` from the root passed to `runMain`. It starts polling at runtime
startup, keeps the process alive, and stops new claims during SIGTERM drain.
Drain waits for current claims up to the kernel's deadline; scope teardown waits
for them before releasing database and publisher resources, bounded by the
kernel's stop deadline. The same options and outbox lag check apply.

The [standalone example](https://btravstack.github.io/btravstack/reference/outbox#standalone-processes-outboxruntime-options)
shows the complete root. Keep `outbox()` when embedding a relay in an HTTP or
worker process.

## Options

| Option                      | Where                                                 | What it is                                                                   |
| --------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| `OUTBOX_TENANTS`            | environment, or `configuredOutboxTenants`'s `tenants` | the tenants the relay serves, comma-separated — required                     |
| `OUTBOX_TENANTS_REFRESH_MS` | environment, or `tenantsRefreshMs`                    | how long before the relay asks its tenant source again (default 10 s)        |
| `OUTBOX_POLL_MS`            | environment, or `pollMs`                              | the idle sleep between sweeps (default `200`)                                |
| `OUTBOX_MAX_LAG_MS`         | environment, or `maxLagMs`                            | the oldest pending age the `outbox` health check tolerates (default 60 s)    |
| `OUTBOX_RETAIN_MS`          | environment, or `retainMs`                            | how long a published row is kept before the relay deletes it (default: kept) |
| `OUTBOX_CONCURRENCY`        | environment, or `concurrency`                         | how many tenants claim or prune, each on a pooled connection, at once (`4`)  |
| `schema`, `table`           | `prismaOutboxStore(db, {…})`                          | where the model lives (default `public`, `outboxMessage`)                    |
| `columns`                   | `prismaOutboxStore(db, {…})`                          | the physical column names, for a model mapped with `@map`                    |
| `tenantSetting`             | `prismaOutboxStore(db, {…})`                          | the setting each tenant's reads are pinned to, for `@@rls` (`app.tenant_id`) |

The full table — defaults, semantics, the table's PSL and the reasoning — lives
on [the reference page](https://btravstack.github.io/btravstack/reference/outbox),
which is this list's one detailed home.

## What it decides, and what it does not

**It decides** that delivery is at-least-once, that one relay publishes a
tenant at a time while its claiming session lives — so replicas take turns
rather than race for a tenant's rows, and a tenant's committed facts go out in
outbox order (which is not commit order: the reference page says what that
means for a subject); a session lost mid-batch, like a crash between a publish
and its mark, re-publishes — that a refused
publish stops its tenant's batch and backs that tenant off, and that a tenant
falling behind is unhealthy on `/healthz`. A subscriber deduplicates on the
outbox id, which the publisher puts on the wire.

**It does not decide** what a publish is, which transport it rides or how the
payload is encoded — that is your `OutboxPublisher` — nor the transaction that
writes the row, which is your adapter's. There is no exactly-once and no
second store; the reasons are in [`AGENTS.md`](./AGENTS.md).

## License

MIT
