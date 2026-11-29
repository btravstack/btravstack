# AGENTS.md — @btravstack/outbox

The transactional outbox's relay: the loop that reads committed facts out of a
table and publishes them, the claim that keeps replicas from publishing the
same one, and the table shape it reads. The root `AGENTS.md` is the
authoritative spec; thesis #2 is why this package exists — the outbox plus a
saga is this stack's answer to cross-store atomicity, so the half of it every
application would otherwise copy is a framework concern.

## Public surface

The exports are `src/index.ts` and `src/prisma.ts` (`@btravstack/outbox/prisma`),
each with its TSDoc; `docs/reference/outbox.md` is the reader's page.

## Timestamp precision

Occurrence timestamps are `Temporal.Instant`, including pending reads,
oldest-pending answers and the publisher's envelope. The Prisma raw lane reads
ISO text through `to_json` and constructs an instant without passing through
`Date`, preserving PostgreSQL microseconds independently of the model's codec.
The memory store accepts an explicit instant or stamps the supplied clock's
epoch milliseconds; lag comparisons retain fractional milliseconds.

`temporal-polyfill` is a required peer, selecting native Temporal where it
exists without mutating globals. Its ESM-only distribution makes Node 22.12
the minimum for the outbox's CommonJS entry to load through `require(esm)`.

## What is the application's, and stays so

- **The write.** The business row and its outbox row commit in ONE
  transaction, and that transaction is the adapter's, spelled at the call
  (thesis #2). There is no `append` port for a Prisma application: the row is
  written with the application's own ORM, inside the transaction it already
  opens, and a port would have to reach into that transaction to be any use.
  `memoryOutboxStore().append` exists because an in-process store has no
  transaction to write inside.
- **What "publish" means.** `OutboxPublisher` is a port the application
  provides — the transport, the contract and the payload's decoding are all
  its own. That is what keeps the relay transport-neutral: an AMQP publisher,
  an HTTP webhook and a Kafka producer are three providers of one port, and the
  loop above them does not change.
- **The table, declared in the application's contract.** Prisma 8 has no way
  for a package to contribute a model, and a client is typed by the
  application's emitted contract anyway (`@btravstack/prisma`'s `client`
  argument says why). So the shape is documented — `docs/reference/outbox.md`
  carries the PSL block — and `prismaOutboxStore` reads it in raw SQL.

## The claim is per tenant, and that is a choice of three

Three shapes were on the table, and the one shipped is the only one that keeps
both promises at once:

1. **`FOR UPDATE SKIP LOCKED` on rows** stops two replicas taking one row, and
   lets them take a tenant's rows 1–32 and 33–64 at the same moment — so the
   second batch can reach the broker first, and a subject's tombstone can
   overtake its create.
2. **A lease column** (`claimedUntil`) has the same reordering, adds a
   migration, and duplicates the moment a batch publishes slower than the
   lease is long.
3. **A per-tenant advisory lock, held by the claiming transaction** — what
   ships. `pg_try_advisory_xact_lock(hashtext(table), hashtext(tenant))`: a
   relay that does not get it skips the tenant rather than waiting, and the
   lock dies with the transaction, so a crashed relay frees it with its
   connection. One tenant is published by one relay at a time, so no two
   batches of one tenant are ever in flight together, and throughput scales
   across tenants.

## What the claim orders, and what it cannot

**The claim orders what is visible; it cannot order what has not committed.**
An outbox id is allocated when the row is inserted, not when its transaction
commits, so transaction A can hold id 1 open while B commits id 2 — and the
relay, seeing only id 2, publishes it first (`prisma-outbox.spec.ts`, "publishes
what has committed, so a lower id still in flight goes out after a higher one",
pins exactly that). The guarantee is therefore: a tenant's committed facts go
out in outbox order, one relay at a time — never outbox order as a promise of
commit order.

**Per-subject order rests on the subject's own row**, and that is where it
belongs: two writes about one subject conflict on that subject's business
row, so the second cannot take its outbox id until the first has committed,
provided the outbox row is written AFTER the statement that takes the row.
`prismaOrderRepository` is spelled that way — `create` then the outbox row;
`delete` then the tombstone, which cannot even see a create that has not
committed. A write that inserts its outbox row first gives this up.

**Coordinating writers with the relay was measured against this and
declined.** The shape: every writer takes `pg_advisory_xact_lock_shared` on the
relay's (table, tenant) key, and the relay takes the exclusive key briefly to
read a watermark below which nothing is in flight. A blocking barrier queues
every new writer of the tenant behind the oldest in-flight write, so one
transaction left idle turns into a tenant-wide write outage; a non-blocking
one never fires for a tenant written continuously, and the relay starves. And
every writer of the table must remember the lock — one that forgets silently
reopens the gap — which is a burden on the very transaction thesis #2 leaves
to the adapter. Per-subject order through the business row costs nothing and
cannot be forgotten by a writer that writes the row.

**A subscriber deduplicates on the outbox id**, which the publisher must put
on the wire — `examples/order-amqp-worker` sends it as `eventId`. Neither the
subject (many facts per subject) nor `occurredAt` (every fact one transaction
writes shares one `now()`) names a single fact.

The two-key form namespaces by table, so two outbox tables never contend and
a lock some other code takes on a single bigint never collides. A `hashtext`
collision between two tenants only serialises them.

**The cost is stated, not hidden**: the claim, the publishes and the mark run
in one transaction, so a relay holds one pooled connection per claimed tenant
for that tenant's batch. That is an interactive transaction — the shape
thesis #2 refuses for a unit — and it is accepted here because it is bounded: by
`concurrency` (#493), and by each 32-message batch, never by requests.

**`concurrency` is the bound, and its default is a fraction of the pool.**
Unbounded, every configured tenant claimed at once, so as many busy tenants as
the pool has connections pinned all of them, and a publisher that opens its
own transactions on the same database waited out its connection timeout behind
the claims it was serving — every batch failed, and every tenant retried in
lockstep. Prisma 8 builds its pool from a URL with `pg`'s default `max` of 10
and exposes no option to change it, so the default is `4`: enough to keep
tenants moving past one slow publisher, and six connections left for the
publisher, the requests and the health check. A relay that wants none of the
application's pool is handed a store over a client of its own —
`prismaOutboxStore` takes any client.

The bound is a FIFO semaphore around each round of a tenant's loop — the
sweep and the prune after it share one slot, since a prune takes the tenant's
lock on a pooled connection just as a claim does, and a prune outside the
bound would hold connections the bound promised to leave — with a freed slot handed to
the longest waiter rather than returned to the count. A tenant whose batch
came back full is due again at once, so with a count a woken waiter re-checks,
whether the backlog retakes its slot first is down to microtask order; handed
over, it never is, and the backlog queues behind every tenant already waiting
(`relay.spec.ts`, "hands a freed slot to the waiting tenant before a backlog
takes it back", which fails against a waiter that polls the count). The wait is aborted by the relay's stop signal like
its sleep, so a tenant queued for a slot neither delays `release` nor sweeps
after it, and a slot handed over just as the stop lands is given back unused —
release waits for the batches in flight and nothing else.

**Claim-and-release was declined, and so was a bound on a batch's wall-clock
time** (#493's other two proposals). Claim-and-release — mark the rows with a
lease, commit, publish outside the transaction, mark them published — frees
the connection by freeing the TENANT: once the lease lapses while the first
relay is still publishing, a second relay claims the same tenant and can put
later facts on the wire first, which is the reordering the per-tenant claim
exists to rule out (shape 2 above, the lease column). A deadline on the batch
has the same hole from the other side: abandoning a publish that timed out does
not stop it, so it can still land after the next relay's publish of the facts
behind it. A publish that can hang is the publisher's to bound — it knows its
transport, and answering `Err` on a timeout of its own leaves the row pending
in order, which the relay already handles.

**One relay per tenant holds while its claiming session lives, and no
longer.** The lock is the session's: if the database ends that session
mid-batch, the lock is freed while the relay is still publishing, and another
relay can claim the same unmarked rows. The configurable case is closed — the
claim sets `idle_in_transaction_session_timeout` to `0` for its own
transaction (`set_config(…, true)`, a user-settable parameter), since the
transaction sits idle while the publisher works; `prisma-outbox.spec.ts`'s
"keeps its claim through a publish slower than the server's
idle-in-transaction timeout" runs a pool whose sessions time out at 200 ms and
fails without it. The lift is the claim's first statement, so the timeout
still runs between `BEGIN` and it — and a fresh Prisma 8 client's first query
verifies its contract marker there, over a second connection. A timeout
shorter than that ends the session before the lock is taken: the sweep fails
and backs off, and nothing is published twice. That spec's fixture issues one
query outside a transaction first, for exactly this reason. The rest — a
terminated backend, a failover — is delivery
being at-least-once, which the outbox id deduplicates. Probing the session's
liveness between publishes was declined: it narrows the window without
closing it, at a round trip per message.

**The id is a `BigInt`.** An `int4` sequence ends at 2^31 − 1, under a month at
a thousand facts a second; `int8` read as a JS number is exact to 2^53, past
which the store defects rather than round an id onto a neighbour's — a
rounded id would be marked, and deduplicated on, as some other row. Widening
an existing table takes the column and its `SERIAL` sequence both, which is
why the example's migration alters the sequence too.

**Measured, against the shared PostgreSQL** (`examples/order-infrastructure`'s
`prisma-outbox.spec.ts`, "publishes every message exactly once across four
racing relays"): four relays sweeping one tenant in batches of four published
48 messages exactly 48 times, in write order. With the lock check disabled the
same spec published them 132 times.

## The loop

- **A refused publish stops the tenant's batch.** Publishing the rest would
  let a later fact overtake the refused one. The price is head-of-line
  blocking — a message the publisher refuses forever holds its tenant — which
  is what the health check exists to surface: `outbox` reports unhealthy
  once a tenant's oldest pending message is older than `maxLagMs`. The report
  names no tenant — a tenant id on an unauthenticated probe is a customer
  list — so each tenant behind is one `outbox` / `health` error to `Observers`,
  the lag as a detail.
- **Each tenant keeps its own clock.** After a failed sweep its back-off
  doubles from the poll interval to 30 s and resets on a clean one; after a
  full batch it is due again at once, so a backlog drains at the publisher's
  speed rather than 32 per poll; when idle it waits `pollMs`. One counter for
  the whole sweep was the first shape, and it let one tenant's poison message
  hold every other tenant to its back-off. Each tenant has its own loop, so a
  pending claim or publish holds that tenant and one slot; one loop for all
  tenants left later tenants waiting for the first pending publisher.
- **The health check is one connection** — `OutboxStore.oldestPending` over
  every tenant at once. A connection per tenant per `/healthz` queues the pool
  behind the probe that is meant to report it. The Prisma store pins each
  tenant in turn on that one connection (see **Row security** below), so it is
  a round trip per tenant: bounded by the configured tenants, as the claims
  are.
- **The sleep is the kernel's `Clock`**, aborted by the relay's own stop
  signal, so `release` returns as soon as the in-flight batches have, an idle
  relay pins nothing (`systemClock`'s timer is unref'ed), and a spec drives the
  loop with `createFakeClock`. There is no `Clock` PORT in the kernel, so the
  clock is an option rather than an injection.
- **Embedded relays: started by `acquire`, stopped by `release`** — so it publishes before the
  runtime accepts anything, and is stopped after the runtime has drained and
  before anything it depends on (the publisher's client) is released, which is
  di's reverse-acquisition order and no code of this package's.
- **No logger.** A claim and a publish are each an `Observers` operation; the
  claim is `traced: false`, since a span per tenant per poll would bury the
  publishes. The tenant is an attribute — the relay is told its tenants, so it
  is bounded — and the outbox id and subject are details.

## Row security: every read is pinned (#476)

The table may carry `@@rls` like every other tenant-owned table, because the
store pins each tenant before it reads or marks — `set_config(tenantSetting,
tenant, true)`, transaction-local. Four details are load-bearing:

- **The pin rides the claim's first statement**, beside the lock and the
  idle-timeout lift, so the claim costs no extra round trip, and it dies with
  the transaction: no pooled connection carries it to the next caller.
  `prisma-outbox.spec.ts`'s "leaves no pin on the pool's connections" fails if
  it is made session-scoped (`false`), measured.
- **The pin is unconditional.** A store that pinned only when told to would,
  on a table under `@@rls` whose option was forgotten, be handed nothing and
  report nothing pending — a stopped relay that looks healthy. On a table
  without row security the pin changes nothing.
- **The health check pins per tenant.** A policy is read once per statement,
  so no single statement sees two tenants. A narrowly granted path — a
  `SECURITY DEFINER` function answering every tenant's oldest pending time —
  would restore one round trip, at the cost of a privileged object the
  application must own and review. Declined until a deployment's tenant count
  makes the per-tenant reads outlast the kernel's health deadline.
- **The lock key did not change**, so relays of the previous release and this
  one still exclude each other during a rolling deploy.

`columns` exists for a model mapped with `@map`: the store names each column
by its physical name and reads it back under the port's own.

## Retention is the relay's (#487)

This was declined once, as housekeeping that belonged to whoever owned the
database. Row security moved it here: under `@@rls` a delete has to pin each
tenant, name the mapped columns and know the table — what `prismaOutboxStore`
already does, and what every application would otherwise copy. The outbox is
delivery state, and a published row may carry data that must be erasable.

- **Off unless configured.** `OUTBOX_RETAIN_MS` defaults to `0`, which keeps
  every row, so a deployment that treats the table as a log is unchanged.
- **Published rows only, under the tenant's lock.** A claim reads pending rows
  and a prune deletes published ones, so the two never touch the same row; the
  prune still takes the claim's advisory lock, and skips a tenant another relay
  holds, so no two deletes of one tenant ever overlap. The lock is the
  transaction's, so it serialises deletes rather than electing a pruner: each
  relay keeps its own cadence, and N replicas delete up to N batches per
  interval. Coordinating that cadence was declined — it needs shared state, a
  per-tenant stamp in a table every application would have to migrate, or a
  per-tenant leader the relay does not have — for a cost that is linear in
  replicas, with every delete bounded and none concurrent.
- **One bounded batch per round, paced.** A thousand rows per statement
  (`id IN (SELECT … LIMIT n)`), so no round holds a long lock or writes a
  burst of WAL. A full batch makes the next one due a second later: a loop
  deleted a long history ahead of every new fact, re-pruning on the very next
  sweep was five deletes a second, and a strict minute capped retention at a
  thousand rows a minute — under a busy tenant's publish rate, so it would
  never catch up. The loop keeps two deadlines, the sweep's and the prune's,
  and wakes for the earlier: waking to prune and sweeping anyway retried a
  refused publish every second, past the backoff it had earned.
- **Aged from the mark, on the mark's clock.** The mark writes
  `clock_timestamp()`: `now()` is the claim's transaction start, before the
  publisher ran, so a publish slower than the retention made a row prunable the
  moment it went out. And `prune` takes an AGE, not a cutoff, so the store
  measures it on the clock it stamped with — a host clock ahead of the database
  would otherwise delete a fresh row under a short retention.
- **After any sweep that did not come back full, once a minute per relay.** A
  tenant with a backlog publishes before it prunes, but a FAILED sweep prunes
  too: a head message the publisher refuses forever fails every sweep, and an
  idle-only rule would have held that tenant's retention — the erasure half of
  it — back for as long as the refusal lasted.
- **Not a Temporal Schedule.** Scheduling is Temporal's by the role map, but a
  cluster to prune the relay's own table is the "cluster for one nightly job"
  floor `run-something-on-a-schedule.md` warns about; this is a property of the
  relay, not a workload.
- **No archive, no erasure on request.** The subscriber's store is the archive,
  and deleting one subject's rows now — published or not — is the
  application's operation.

## Why tenants are configuration

The relay's tenant list is boot configuration, independent of any caller's
unit. Embedded relays run outside units; standalone claims open units carrying
the configured tenant for infrastructure correlation. Sweeping "whatever is in the table" is how one deployment broadcasts
another's facts. `OUTBOX_TENANTS` has no default for that reason, and naming
them is also how relays are sharded. A single-tenant application names one.

**The cost, stated plainly: a new tenant is a configuration change and a
rollout**, and an unlisted tenant fails silently twice — its rows are never
delivered, and the lag check, which asks only about the listed tenants, never
sees them. A tenant source the relay re-reads each sweep (#495) is deferred,
not declined: it makes the tenant count unbounded, and `concurrency` is what
now keeps that from becoming the pool's count. It is revisited once the bound
has run in a deployment; the register entry carries the trigger.

## Deliberately not here

- **Parking a poison message** (#494). The publisher is the terminal lever:
  it records a message it will never get out where the application keeps its
  dead letters and answers `Ok`, so the relay marks it — and later facts about
  that subject go out without it, which is the stated cost. An attempt counter
  with a parked column was declined: a count-based skip parks a message for
  having failed N times rather than for being unpublishable, so a broker down
  for N back-offs parks a create and lets its tombstone overtake it silently;
  and the table is the application's model, so every adopter would migrate
  for a judgement only the publisher can make.
- **Exactly-once.** A crash between a publish and its mark re-publishes; a
  subscriber dedupes on the outbox id. No outbox can do better without the
  broker joining the database's transaction.
- **A second store adapter.** `OutboxStore` is four methods, and the reasons
  `@btravstack/prisma` is the only persistence starter (root **Persistence**)
  hold here too.
- **A partial index.** The store's queries filter on `tenantId` and
  `publishedAt IS NULL` and order by `id`; an index for that is the
  application's migration, sized by its own table. The reference page and
  `examples/order-infrastructure`'s contract declare one, so the copy an
  adopter starts from has it.

## Standalone relay lifetime

`outboxRuntime()` exports the kernel's runtime port under `OutboxRuntime`,
sharing configuration, health checks and the poll loop with `outbox()`. It is
a delivery deployment, not a fourth transport or a scheduler. The application
root exports the runtime and health checks explicitly.

The standalone provider acquires dependencies at graph construction but starts
polling only at runtime startup. A referenced timer belongs to the runtime and
stays referenced through drain and is cleared only when the relay finalizer
settles; the poll clock remains unref'ed. A held publish must not let Node
exit before the kernel reports its deadlines. Claims run
as kernel units so deadline accounting includes deliveries. Drain stops future
claims and prunes and races current claims against its signal. It does not
cancel publishing or free the claim early: the resource finalizer still awaits
the loop before di releases dependencies, with the kernel's stop deadline
bounding that wait. Store and publisher failures keep retrying; an unexpected
loop end is reported through `Serving.stopped`, withdrawn on requested stop.

The fail-fast loop aggregate feeds `Serving.stopped`, while a separate
all-loops-settled barrier guards stop and finalization. One tenant's defect
must notify shutdown promptly without releasing dependencies beneath another
tenant's surviving claim. Stop aborts idle loops, waits for every loop, then
preserves the original failure for the shutdown path.
