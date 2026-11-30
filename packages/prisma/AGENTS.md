# packages/prisma

The Node floor is `>=26.1`, like every package; it exceeds what
`@prisma/cli-engine` pulled in by the required Prisma peer needs.

The Prisma starter's public surface. The root `AGENTS.md` is the authoritative
spec for the kernel and the conventions; this file holds what only matters when
you are working under `packages/prisma/`.

**This package is on Prisma 8**, which is a different package family rather than
a version bump: `@prisma/orm-postgres` is the one peer, and `@prisma/client`,
`@prisma/adapter-pg` and `@prisma/instrumentation` have no successor. It is
pinned to an exact release candidate in the catalog for the reason oRPC's beta
is — the surface moves between candidates.

**The three catalog numbers are deliberately unaligned**, and the alignment
belongs upstream rather than here: Prisma ships three release trains and pins
across them exactly, so `prisma@8.0.0-rc.27` depends on
`@prisma/cli-engine@0.9.0` and `@prisma/orm-toolchain@8.0.0-rc.20`, while
the catalog pins `@prisma/orm-postgres` to `8.0.0-rc.20` and supplies the
toolchain's required `@prisma/cli-engine@0.9.0` peer. These are the
versions adopted together, not a claim about the current dist-tags. Do not "fix" them to one number — for two of the three it
names a version that was never published. The CLI's toolchain and the
facade must use the same ORM train: their contract contributions are an exact
versioned interface, so a CLI-only bump can refuse the application's packs
during `contract emit` before any application code runs.

**Two Prisma trains, and the peer admits both** (issue #641). The peer is
`^8.0.0-rc.11`; the default catalog is the newest train and the
`prisma-floor` catalog the oldest (`@prisma/orm-postgres@8.0.0-rc.11`,
`prisma@8.0.0-rc.15`, `@prisma/cli-engine@0.4.0`), resolved only by
`internal/prisma-floor`. The floor is not a courtesy. Toolchain rc.15 stores a
column's `dataType` instead of its `nativeType`, later toolchains refuse an
older snapshot, and Prisma's only path rewrites every released migration's
snapshot and `migrationHash`, then re-signs every database
(`data-type-in-contract` and `sign-databases-after-upgrade` in its upgrade
notes). An
application that never edits a released migration cannot take that path, and
0.44.0, which raised the peer to rc.18 for the middleware alone, left it with
no `@btravstack/prisma` release at all.

- **Raising the floor is a breaking change**, made in a major with a migration
  guide, never as a side effect of adopting a newer train. Adopting one means
  the default catalog moves; the floor workspace stays.
- **Everything this package touches must work on both.** The probe, the
  row-security check, `/result`, `/rls` and the tenant listing use only
  `raw.sql`, `affectedCount()`, `returnsRow()`, `runtime().query/close` and
  `transaction`, which neither train changed. A new use of the client is
  checked against the floor workspace, which boots the starter over a real
  rc.11 client.
- **The floor's migrations are a fixture, never edited**: the order example's
  history as released under rc.11, applied by the floor CLI's `db migrate` and
  checked by `db verify` against the released marker.

**The client factory changed in rc.19; the starter did not.** New clients take
a typed `contract` value, validated once with
`contractFromJson<Contract>(contractJson)` from the facade's `/static` entry.
The floor keeps `postgres<Contract>({ contractJson, ... })`. Both satisfy the
starter's structural `PrismaLike`; do not raise its peer floor or rewrite the
floor workspace to make application construction look uniform.

**Exported rc.20 clients need a named facade type.** Use an
`OrderDatabaseClient = PostgresClient<Contract>` alias imported from
`@prisma/orm-postgres/runtime` and annotate the client factory's return type.
Inference can expose `NoCollectionClasses` from the transitive SQL family,
which the facade does not re-export, and fail declaration emission with
TS2883 (TS2742 on the consumer compiler). Keep the named annotation rather
than adding the transitive package or disabling declarations.

**`@prisma/orm-postgres` ships its own agent skill**, at
`node_modules/@prisma/orm-postgres/skills/prisma-8/`, which states that it is
the source of truth for the exact installed version and to prefer it over
anything remembered about Prisma. Read it before changing anything here;
`prisma skills sync` keeps it aligned. Its `references/runtime.md` covers the
client factory and middleware, `references/queries-postgres.md` the two lanes,
and `references/supabase.md` the RLS authoring surface — which is core PSL
despite living on that page.

## Production packaging is blocked by the facade manifest (#561)

The Postgres facade's required dependency on `@prisma/orm-toolchain` includes
a required CLI-engine peer and authoring dependencies. Subpath exports choose
code, not dependency closures, so importing `/runtime` does not exclude that
toolchain from a frozen strict-peer production deploy. The example's direct
CLI and compiler entries stay development dependencies; pnpm still deploys
the resolved peers of its production facade. The reference page states the
manifest split and the upstream dependency, with Prisma #30437 as a related
Composer-specific report rather than proof of a fixed Postgres surface.

Do not make this starter's Prisma peer optional, delete transitive packages,
or disable strict peers to label the deployment runtime-only. The peer declares
which client behavior this starter supports. An upstream runtime package or
manifest split must come first; its adoption must retain typed emitted-contract
consumption, the database-role probe and pool teardown, and pass a frozen
production deploy and non-owner PostgreSQL boot in a non-root distroless image.

## Public surface

- **`prismaDatabase(name)({ client })`**: its signature, what it needs and
  exports, and the `PrismaLike` constraint on its client are
  `docs/reference/prisma.md`'s and `src/prisma.ts`'s TSDoc — including why
  `client` is the one thing this package cannot own. What follows from that:
  the `@btravstack/cache` shape (a fixed `CacheService`, a memory adapter and a
  real one) does not apply here, and issue #135's adapter-seam option was
  refused.

- The port is a cast rather than a class expression, and the provider is
  resourceful, failing with `DatabaseUnreachable` when the probe it runs while
  opening goes unanswered and with `RowSecurityBypassed` when row security
  would not apply to the role: the comments and TSDoc in `src/prisma.ts` say
  why.

**Nothing here imports `@prisma/orm-postgres`, and it is still a peer.** Every
shape this package needs of a client is structural, so there is no import and
knip reports the dependency unused — `knip.json` ignores it for this workspace
deliberately. The Postgres facade requires `temporal-polyfill` as a peer even when this
starter imports no facade code. Its development consumers (`packages/prisma`,
`packages/outbox` and `examples/order-api`) provide that peer explicitly;
Knip's dependency allowances name it in those workspaces because their own
source does not import it. The production infrastructure example holds it as
a runtime dependency. Strict peer installation verifies that it is required.
The peer stays because the BEHAVIOUR is version-specific:
`affectedCount().build()`, `middleware` as a construction option,
`runtime().close()` and the raw lane's tagged template are all Prisma 8's, and
a range is the only place that can be said to an installer.

**`PrismaLike` describes almost nothing, and that is measured rather than
lazy.** It requires `raw.sql` and `runtime` to EXIST and types neither. A
parameter is contravariant, so spelling either signature out refuses every real
client: the genuine `raw.sql` takes the target's own `RawSqlInterpolation`
union and its own `ContractRawRowSpec`, both narrower than anything a package
that cannot see a contract could name, and `runtime().query` takes the
contract's own `SqlOrmPlan`. Every attempt to describe them produced
`Type 'unknown' is not assignable to type 'SqlOrmPlan<unknown>'` on the
example's own client. What the starter actually does with them goes through one
cast, `probeable`, whose type is spelled once beside it. A client missing
either member is still a compile error, which is the whole job of the
constraint.

**The health probe is `SELECT 1` terminated by `affectedCount().build()`, run
through `runtime().query`.** Three things about that are deliberate:
`affectedCount` decodes no row, so the probe depends on no codec at all; the statement still RUNS, so a pooled client whose
server is gone cannot answer it, which `$connect()`-style probes could not
distinguish; and it goes to `query` rather than `execute` because
`affectedCount()`'s builder answers `build(): SqlQueryPlan<AffectedCount>` — a
query plan despite the name. That last one cost a round of red typechecks.

**The client is probed while the scope opens** (issue #460), and that reverses
an earlier "no query during acquisition". Prisma 8 verifies its contract marker
on first use, on a connection of its own, so a fresh pool whose first statements
are as many concurrent transactions as it has connections deadlocks: every
connection waits on a check that cannot get one. The earlier note advised a pool
of at least two, which only covered a pool of one. Measured on
`examples/order-infrastructure`'s `database.spec.ts`: 25 concurrent transactions
on Prisma's default pool of ten committed none before the probe and all after.

- **It fails the boot with `DatabaseUnreachable`**, the way the Redis cache, the
  AMQP client and the Temporal client already do. It carries the name and the
  driver's cause, never the URL, which holds credentials. The wait is the pool's
  own `connectionTimeoutMillis`, which the application sets in its `client`
  arrow; a starter timeout would duplicate it.
- **A failed probe closes the pool itself**: `release` runs only for what was
  acquired.
- **It refuses a role row security does not apply to** (issue #498), with
  `RowSecurityBypassed`: after the probe, one statement lists every
  row-secured table the role is exempt from — as a superuser, with
  `BYPASSRLS`, or as an owner of a table that is not `FORCE`d, ownership read
  through `pg_has_role(…, 'USAGE')` so a member inheriting the owner's
  privileges counts too. It lives in the ROOT entry rather than in `/rls`
  because the boot is `prismaDatabase`'s: `/rls` composes nothing that runs at
  boot, and an application on the owner's URL is exactly one that may never
  have reached for `tenantPinned`. A database with no row-secured table
  answers no row, so the check costs those applications one statement and
  nothing else. **There is no opt-out**, because nothing in this repository
  needs one: the gate and `pnpm dev` already boot as `orders_app`, and a
  deployment that wants the owner's privileges at runtime has no use for a
  policy. **The health check's reason is a fixed sentence**: a driver's
  message names hosts and roles and `/healthz` is served off the loopback
  interface, so the rejection goes to `Observers` (`database` / `health`) as
  the cause. **The health check does not carry it**: `/healthz` reports a
  dependency's reachability, and a role is not something that degrades under a
  running pool. It decodes three `pg/text@1` columns, a codec the Postgres
  target registers whatever the contract declares — the registry is built
  from the target, adapter and extensions, not from the contract's columns.
- **It does not catch a marker mismatch.** Prisma rc.11 warns once and carries
  on; `prisma db verify` is the deploy-time check.
- **A middleware that answers an unannotated plan would answer the probe too**,
  and the health check with it — both run the same `SELECT 1` through
  `runtime().query`. Prisma's own cache middleware cannot: it caches only plans
  carrying `cacheAnnotation`, and the probe carries none. Checking each
  answer's `source` was weighed and declined for a middleware nobody ships.

### `@btravstack/prisma/result`

The unthrown bridge, and **it imports `unthrown` and nothing else** — no
`@btravstack/*`, no `@prisma/*`. That is not tidiness: this module is meant to
move to the `unthrown` repository as a package of its own once Prisma 8 is
stable (issue #327), and an import from here would make that a port rather than
a file move. The Prisma error shape it reads is declared structurally
(`SqlQueryErrorLike`) for the same reason.

**It keys on SQLSTATE, not on a vendor code**, which is the improvement Prisma
8 handed us: `23505` arrives with the `constraint` the database named, where
v7's `P2002` could not say which unique index fired. Three arms —
`UniqueConstraintViolation`, `ForeignKeyViolation`, `NotAuthorized` — and
everything else is a defect, because a syntax error, a dead connection or a
deadlock is infrastructure a caller cannot act on differently.

**A code the application raises on purpose is the one exception, and the
caller opts in** (issue #489): `raises: ["OR001"]` on `tryQuery` or
`tenantPinned` models it as `RaisedException<"OR001">`. Opt-in rather than a
fourth default arm because an unlisted code is still infrastructure — a
`P0001` from someone's forgotten debug `RAISE` is not a refusal to triage — and
because a default arm would break every exhaustive `mapErrCases` in every
consumer. `Raised<S>` distributes, so `never` (nothing listed) adds nothing —
`result.test-d.ts` pins both halves — and each listed code is its own arm.
The three modeled SQLSTATEs win over `raises`. `message` is set after
`super`, because `TaggedError` reserves it as a payload key.

**Contention is on the defect channel, measured rather than assumed.**
`examples/order-infrastructure`'s `database.spec.ts` provokes a lock timeout
(`55P03`), a cancelled statement (`57014`), a deadlock (`40P01`) and a
serialization failure (`40001`) on the real server: each is a defect whose
cause keeps its `sqlState`, and the last arrives as a `RaisedException` once
listed, which is the only modeling there is for a snapshot the caller means to
run again. An exhausted pool is the same class with no SQLSTATE at all: a
`SqlConnectionError` from rc.25, a bare `Error` on rc.11. What each transport
then does is its own: oRPC answers `500` and reports the cause, Temporal
retries the activity, and AMQP nacks once outside the retry budget.

**The query observation cannot name the SQLSTATE.** Neither train hands a
middleware the failure: `activityEnded`'s statement result is an outcome, a
latency and a source, and rc.11's `afterQuery` a `completed` flag. So
`database.query` settles `error` with no cause and no class dimension, and the
SQLSTATE reaches an operator only on the line of whichever starter reported
the defect, where `sqlState` is one of the fields the log sinks keep.

**`tryQuery` takes a THUNK.** An `AsyncResult` is eager, so a promise built at
the call site has already started before the Result exists — the hazard
`unthrown/no-async-result-race` reports one layer up. The thunk is wrapped in
`Promise.resolve().then(run)` rather than called directly, so a SYNCHRONOUS
throw from it lands on the Result's channel instead of escaping as a real
throw, which is the one channel this function exists to close.

**Why this is not a Prisma extension, when Prisma 8 does have extensions.**
Two different things carry that name, and neither could host this:

- **`$extends` is gone with the engine.** There is no client wrapper in Prisma
  8, which is exactly why the v7 `tenantScoped` had to be rewritten.
- **A Prisma 8 "extension" is a contract-time package**, registered under
  `extensions:` in `prisma.config.ts`, consuming the framework SPI and
  contributing namespaced type constructors (`pgvector.Vector(1536)`), codecs,
  migration operations and middleware. The skill's `upgrade-extension.md` is
  its whole authoring flow, and `@prisma/orm-extension-middleware-cache` is a
  shipped one.

What an extension contributes is what a contract can **say** and what a
migration **emits**. The client's method types come from the emitted
`contract.d.ts`, so nothing at runtime — extension or middleware — can change
`db.orm.orders.Order.create()`'s declared return from a `Promise` to an
`AsyncResult`. Middleware runs on the PLAN, below the ORM: `interceptQuery`
substitutes rows, and never sees which method the caller invoked. That
asymmetry is why the observability half of this package IS a middleware and
this half is a call-site function.

And it would cost the module its whole point: `result.ts` imports `unthrown`
and nothing else so it can move to that repository as a file rather than a
port (issue #327). An extension would have to consume the SPI, which is a
`@prisma/*` dependency in the one module that must not have one.

### `@btravstack/prisma/rls`

**Policies stay in the application's contract.** `@@rls` on the
model plus a `policy_<operation>` block — and Prisma's planner emits `ENABLE
ROW LEVEL SECURITY` and `CREATE POLICY` as ordinary migration operations. What
is left here is the PIN, plus an optional narrow tenant-listing capability.

- **`tenantPinned(db, tenant, work, options?)`** runs `work` inside a
  transaction whose connection carries
  `set_config(setting, tenant, true)`. `setting` defaults to `app.tenant_id`,
  and the policy must read the **same** name: a mismatch denies every row and
  every write, which looks exactly like row security working.

**Snapshot characteristics precede the pin** (#708). `isolationLevel` accepts
`read committed`, `repeatable read` or `serializable`; `readOnly` selects the
access mode. A single `SET TRANSACTION` runs before `SELECT set_config` on the
same transaction connection. PostgreSQL refuses isolation changes after the
first query, so moving this statement after the pin breaks snapshots. Omitted
characteristics retain the connection defaults, with no extra statement when
both are omitted. Unknown values from untyped callers are defects before any
transaction starts; read uncommitted is refused because PostgreSQL aliases it
to read committed. SQL tokens are selected from validated literals, never
bound as parameters or interpolated from unchecked input.

Use the starter's boot-probed client. On an unprobed client, Prisma may read its
contract marker on the transaction connection before the first submitted plan;
PostgreSQL then refuses `SET TRANSACTION ISOLATION LEVEL` with `25001`. The
starter already probes outside a transaction to avoid the pool deadlock
described above. A standalone client must likewise finish its initialization
query before opening snapshot transactions.

**A work that answers a failure is rolled back, and that is the only
behaviour.** When the value `work` settles with is an `unthrown` `Result`
(`isResult`, so an `AsyncResult` or an `async` function returning one), `Ok`
commits and an `Err` or a defect rolls back, as a rejection does. Committing
on `Err` meant a use case that refused at its second step left its first write
behind, unless the application threw an exception of its own inside the
callback and caught it outside. "Failures are values" has to hold where the
commit is decided, or the helper is a trap.

- **No opt-out, because nothing needs one.** A refusal that must leave a row
  (an audit line, an attempt counter) is not a failure of that write: the work
  answers `Ok` with the refusal as data, or writes it in a transaction of its
  own. An option to commit on `Err` would restore the trap under a name.
- **Only the settled value is read.** A `Result` inside a record or an array is
  data and commits. A plain value commits, as before.
- **The rejection that produces the rollback lives here, once.** Both trains
  roll back when the callback rejects and on nothing else, and rethrow that
  rejection by identity once `ROLLBACK` has succeeded (`withTransaction` on
  the floor train, `runAndSettleTransaction` on the default one). `tenantPinned` mints
  one `Error` per call, rejects the callback with it, and recognises it by
  identity as it leaves `db.transaction`, before `tryQuery` qualifies anything.
  It is never an `instanceof` test, never reaches `qualify`, and never reaches
  the caller.
- **A rollback that fails is a real defect.** Prisma then rejects with its own
  `RUNTIME.TRANSACTION_ROLLBACK_FAILED`, the starter's rejection as its
  `cause`, having given the connection up. The identity test does not match,
  so the caller gets that defect rather than a refusal Prisma could not undo
  cleanly. That holds on both trains when `ROLLBACK` itself fails. When
  `rollback()` rejects after the driver's `ROLLBACK` succeeded, the trains
  differ: the floor train wraps it the same way, while the default train logs
  that error and rethrows the callback's rejection. The caller then gets the
  refusal, which is right: the database did roll back.
- **The work's defect is not qualified a second time.** It comes back as this
  call's defect with the work's own cause. A cause carrying `23505` that the
  work already declared a defect stays one; passing it through `qualify` would
  turn it back into a `UniqueConstraintViolation`.
- **A refusal is not an observed error.** `queryObserver` settles statements
  only, on both trains, and a refusal fails no statement. The transaction
  activity the default train ends is ignored like every non-statement one.
- **The type did not move.** The answer is still
  `AsyncResult<R, SqlError | Raised<S>>`, with the work's `Result` whole on
  the `Ok` channel. Flattening it into `AsyncResult<T, E | SqlError>` was
  declined: the return type would become conditional on `R`, deferred through
  every generic wrapper such as the example's `pinned<R>`, and wrong for a
  work typed `unknown`; and the SQLSTATE arms would join the use case's errors
  in one union, so an adapter could no longer fold the three arms into the
  defect channel without naming every refusal of every use case. One
  `flatMap((settled) => settled)` is the fold, written where the adapter has
  already triaged.
- **Characteristics are orthogonal, with one consequence.** `isolationLevel`
  and `readOnly` are set before the pin whatever the work answers, and rolling
  back a read-only transaction changes nothing. Under `serializable`, a refused
  transaction never reaches the `COMMIT` that validates what it read, so its
  refusal has the standing of any read from a transaction that did not commit.
  The reference page says so.
- **Still no retry.** A serialization failure or a deadlock is a defect under
  the SQLSTATE policy, and the starter never runs `work` twice.
- **`@btravstack/outbox/prisma` does not share this.** Its store opens its own
  `db.transaction` for the claim, and its relay answers
  `AsyncResult<…, never>` read with `.get()`, which rethrows a defect's cause
  and so already rolls the claim back.

**It opens a transaction because the pin is transaction-local, and that is the
whole design.** A session-scoped pin (`set_config(..., false)`) followed by a
separate query was measured to work — and only because the pool happened to
hand back the same connection. That is the shape a `beforeQuery` middleware
would have taken, and it is why there is no middleware here: it fails silently
under concurrency, which is the worst possible failure for this feature.

**What this replaced is worth knowing, because it was a lot.** The Prisma 7
`tenantScoped` was a `Prisma.defineExtension` carrying: a `$allOperations`
query hook (so raw SQL was pinned too), a recursion guard that issued every
`set_config` through the PRE-extension client, a `$transaction` override that
was `this`-polymorphic to keep `tx` typed, a refusal of `$transaction([...])`
because the array form could not be pinned atomically, and a hand-copied
`ITXClientDenyList` held honest by a type-test gate. None of it survives, and
none of it is missed: Prisma 8's own transaction does the work.

**The casts inside are the same kind as `probeable`'s**, and for the same
contravariance reason — `Raw` for the tagged template, and one on `tx` for
`query`. The public `Pinnable<Tx>` requires `raw.sql` to exist and describes it
no further.

**Its spec is stubbed, by this package's own rule** (no container, which
`vitest.config.ts` explains). What `rls.spec.ts` pins is the MECHANICS: that
characteristics precede the pin when selected, that the pin runs in the SAME transaction as the
work, that `set_config`'s third argument is `true`, and that the setting name
is the option's. What it cannot prove is that PostgreSQL then refuses the row,
and that proof is deliberately elsewhere: it needs a `NOSUPERUSER NOBYPASSRLS`
role and a policy, both of which belong to the application. It lives in
`examples/order-infrastructure`, against the shared container. Its snapshot
spec commits a concurrent change between two reads, proving repeatable-read
stability, default read-committed visibility, read-only write refusal and both
modeled and defect rollback. `internal/prisma-floor` checks the same
characteristics on the oldest supported client.

The rollback of an answered failure is pinned the same way, twice. The stub
records how each transaction ended, so `rls.spec.ts` holds the decision: which
answers commit, that the `Err` comes back untouched, that a defect keeps its
cause unqualified, and that a failed rollback is a defect. That a real
`ROLLBACK` then removes the earlier write, with no statement observed as
failed, is `rls-snapshot.spec.ts`'s on the default train and
`internal/prisma-floor`'s on the oldest.

**Two gaps are Prisma 8's and are documented rather than worked around:**

1. **There is no `FORCE ROW LEVEL SECURITY`.** `@@rls` emits `ENABLE` only —
   grepping the whole runtime turns up `ENABLE`/`DISABLE` and nothing else — so
   the table's OWNER bypasses every policy, and the owner is the role that ran
   the migrations. What closes it is connecting as a non-owner, which
   `internal/test-infra`'s `provisionApplicationRole` already provisions and
   `examples/order-infrastructure/src/rls.spec.ts` pins as a standing test.
   `schema-drift.spec.ts` asserts `forced: false` deliberately, so the day
   Prisma ships `FORCE` the spec goes red and says so.
2. **Grants are not authored.** Prisma 8's own documentation says it writes
   policies and not `GRANT`s; a role with policies and no grant gets a
   permission error rather than filtered rows.

## The example declares a namespace, and the usual reason is wrong

`examples/order-infrastructure`'s contract wraps its models in
`namespace orders { … }`. The folklore reason — `public` is world-writable —
is a PostgreSQL 14 fact: 15 revoked `CREATE` from `PUBLIC`, and measured on
this repository's own 18.1 container `orders_app` already cannot create there
(`has_schema_privilege(…,'public','CREATE') → f`). Do not restate it.

The reason that holds is that a shared database is the ordinary end state and
moving a live table between schemas later is a downtime-risk migration, where
declaring one in the first migration costs a block. Grants scope to the schema
as a consequence, which is why `provisionApplicationRole` grants
`IN SCHEMA orders` and nothing on `public`.

Two mechanics worth knowing before editing the contract: a `policy_*` block
must sit INSIDE the namespace it polices and name its target unqualified
(`target = orders.Order` from the top level is
`PSL_INVALID_EXTENSION_BLOCK_MEMBER`), and the planner still emits a
`Create schema "public"` operation even when nothing lives there — harmless and
idempotent, not a sign the namespace was ignored.

## The `db` ref is committed, and only the AUTHORING command moves it

`migration plan` diffs the contract against an origin: an explicit `--from`,
else the **`db` ref** (`migrations/app/refs/db.json`, a committed file holding
the contract hash a dev database has been brought to), else the empty database.

Three measured facts decide how this repository uses it:

1. **With no ref and migrations on disk, `migration plan` REFUSES** —
   `MIGRATION.PLAN_ORIGIN_UNKNOWN` — rather than writing a recreate-everything
   package. So the absence of a ref is loud, not silent.
2. **With a stale ref, the next plan re-includes the migration already
   shipped.** Measured on `examples/order-infrastructure`: leaving the ref at
   the previous head made a second plan `2 operations` instead of `1`, and
   such a migration cannot apply to a database that already has the first
   (`MIGRATION.PATH_UNREACHABLE`).
3. **`db migrate --advance-ref <name>` is the only apply-time advancement.**
   `db init` / `db update` advance it but are suppressed by `--db`; `db sign`
   advances it either way.

So the example ships **two** scripts and they are not interchangeable:
`db:migrate` is what a DEPLOYMENT runs and writes no file, and
`db:migrate:dev` (`--advance-ref db`) is what the author of a migration runs
against their own database. Neither the vitest `globalSetup` nor `pnpm dev`
advances the ref: both migrate a throwaway container, and a `pnpm test` that
wrote a tracked file would be a worse bug than the one it prevented.

## Engine tracing is gone, with the engine

Prisma 7's `instrument.ts` wrapped `$extends({ query: { $allModels:
{ $allOperations } } })` and `tracing.ts` contributed a loader for the optional
`@prisma/instrumentation` peer to `Instrumentations`. Prisma 8 is a TypeScript
runtime with no engine and explicitly ships no telemetry package, so both files
are deleted and `Instrumentations` is no longer in this module's exports.

**One middleware replaces them**, on four hooks, and it is strictly better: a
middleware sees every lane — the ORM's, the SQL builder's and the raw one —
where `$allModels` saw only the first.

**One middleware, the hooks of both trains** (issue #641). rc.18 replaced the
per-statement hooks, and a consumer whose migrations were released under rc.11
cannot follow it without rewriting them (see _Two Prisma trains_ above), so
`queryObserver` carries both sets. Neither runtime refuses a hook it does not
know (`checkMiddlewareCompatibility` reads only `familyId` and `targetId`), and
the sets are disjoint, so each runtime calls its own pair and no statement is
observed twice.

- **From rc.18: `beforeEncode` opens, `activityEnded` settles.** `beforeEncode`
  receives rendered SQL on both lanes. A symbol in `ctx.state` holds the
  finisher for that activity, so concurrent statements stay apart without a
  map. Transaction and client activities such as `orm-call` are ignored;
  only a statement result settles a query observation. The structural hook
  accepts those client activities so rc.19 and later middleware remains
  assignable without importing a target. `failed` or `stopped` settles
  `error`; `succeeded` settles `ok`. A statement refused before encoding never
  opens an observation.
- **Up to rc.17: `beforeQuery` / `beforeExecute` open, `afterQuery` /
  `afterExecute` settle**, paired in a `WeakMap` keyed by the operation's
  context, the one object rc.11 hands every hook of a statement (the floor
  spec proves it against a real client). Weakly, because rc.11 does not end
  every statement it began: one refused after `beforeQuery` (a later
  middleware, a codec, an abort) never reaches `afterQuery`, and a map keyed
  by `planExecutionId` would hold its finisher for the client's lifetime.
  Such a statement's observation is never settled; it is collected with its
  context. Both pairs, because a SQL-builder write with no `RETURNING` run
  through `runtime().execute(plan)` never touches the query hooks. A failed
  statement arrives as `completed: false`.

Either way the operation STARTS before the driver runs, because `Observers`
answers a finisher precisely so a span can be opened around the work, and the
runtime's own `latencyMs` is not passed along: the observer's duration is its
own. `internal/prisma-floor` proves the rc.11 pair against a real client, and
the order infrastructure example proves the rc.18 pair.

**The middleware is a CONSTRUCTION option, not a wrapper**, which is why
`PrismaBinding` carries it: Prisma 8 has no `$extends` to layer one over a
built client, so the starter hands its hook to the application's `client` arrow
and the arrow spreads it in. An application that drops it gets no observation
and no error — that is the one thing this seam cannot enforce.

## Timestamps: the `String` variants, deliberately

`Timestamptz` and its siblings read and write `Temporal` values, and Prisma's
runtime checks for a global `Temporal` at the first query touching one, throwing
`RUNTIME.TEMPORAL_UNAVAILABLE` without it. Prisma's documentation dates that
global to Node 26.8.2; every Node this repository supports, from 26.1, already
ships it, so the check passes on the floor. The example's contract still uses
`TimestamptzString`, which carries PostgreSQL's own text: the adapter, not a
Prisma codec, decides how that text becomes the value its port speaks. The Postgres facade now requires `temporal-polyfill` for its control plane,
even when application fields use the string presets. The example installs that
peer explicitly; it does not install it into the global Temporal slot.

## Not included, deliberately

**Transactions**, because commit boundaries belong to the adapter and
`db.transaction(fn)` is already the primitive — the `rls` subpath is not a
counter-example: it opens one transaction to pin a setting on, and the work
inside it is the caller's. Rolling that one transaction back when its work
answers a failure adds no boundary: it reads the answer the caller gave.

Running migrations and a readiness contribution are not here either: `src/prisma.ts`'s
TSDoc and the root's **Health checks** section say why.

### A narrow tenant-listing capability

`tenantListing` on `/rls` returns a Result containing a structural `rawSql`
operation definition and a typed `list(db, after?)` query. The package still imports
no Prisma runtime. The operation targets the table's `rlsPolicy`, because the
installed Prisma target's metadata has no function object kind. Functions are
not contract elements; the generated raw operation belongs in the application's
reviewed migration, never in process boot.

The declaration quotes identifiers and literals separately, validates the
PostgreSQL byte limit and UTF-8 round trip, and encodes coordinate separators
in its operation ID so dotted physical names cannot collide. Names are
configuration, never query parameters. The function takes an optional text
cursor and returns at most 100 distinct IDs in bytewise (`C`) order, in one
text column only. Resume after the last ID until a page is empty; discovery
does not freeze concurrent writes. Its body qualifies the table and builtin cast,
fixes the search path and enables row security for its own duration. Function
identity signatures also qualify `pg_catalog.text`; installation is tested
with a shadowing text domain before pg_catalog in the migrator search path.

The owner policy checks `CURRENT_USER` as well as its role, so inheriting that
role does not silently broaden an application's ordinary reads. Installation
also refuses caller membership in the owner, schema CREATE through any role
the caller can assume (including SET-only paths), superuser
or BYPASSRLS roles, and applicable restrictive read policies that would defeat
the owner's permissive listing policy. Owner and caller must already exist;
the deployment owns role provisioning. Prechecks require the executing migrator
to be able to SET ROLE to the owner (`pg_has_role` with `SET` on PostgreSQL 16+,
`MEMBER` before 16). An ordinary
migrator needs that membership provisioned before applying the operation.
The owner receives SELECT on the tenant column only, plus schema usage.
Effective SELECT on any other column is refused, including PUBLIC, inherited
and table-owner privileges. Use a dedicated NOLOGIN owner.

CREATE, PUBLIC revocation, the narrow EXECUTE grant and finally owner assignment
run in Prisma's migration transaction. CREATE never replaces an existing object;
any same-name overload is refused,
and postchecks require exactly one same-name function. Grant changes precede
ownership transfer so SET-only membership suffices without INHERIT.
Postchecks compare the function body, signature, settings, policy and ACL,
and require non-STRICT execution so the initial NULL cursor runs the body,
including grant options; a wider default grant fails closed instead of being
silently inherited. The checks also guard Prisma's postcheck-before-precheck
skip behavior. The table's existing RLS and FORCE settings are not changed.

Unit specs pin declaration validation and the query boundary. Real PostgreSQL
proofs live in `examples/order-infrastructure/src/tenant-listing.spec.ts`:
bounded cursor discovery, ordinary-role installation with SET-only membership,
payload-grant refusal,
payload isolation, public denial, temporary-table shadowing,
and rejection of widened grants or restrictive policies. Each fixture owns
unique schema and role names on the shared database; nothing alters the
application's production tables or starts another server.

**No pool or timeout options** (issue #497). Each one is already expressible
below the starter, and a second spelling would have to agree with the first:
the timeouts are URL query parameters the `pg` driver sends at startup
(`pg-connection-string` copies every parameter, `Client.getStartupConf` sends
the three timeouts) or an `ALTER ROLE … SET`, and the pool size is written in
the application's `client` arrow. How it is written depends on the train,
read from each published candidate's driver and held at both ends by a spec
against the real server:

- **From rc.25, `poolOptions.max`.** Prisma builds the pool, so `release`
  (`runtime().close()`) ends it. `examples/order-infrastructure`'s
  `database.spec.ts` pins a pool of two: the third statement is refused at
  `connectionTimeoutMillis` with a `SqlConnectionError`, a defect through
  `tryQuery`, and the health member reports `the database did not answer`.
- **Up to rc.24, a `pg.Pool` handed in as `pg`**: those trains read only the
  two timeouts off `poolOptions` and ignore a `max` silently. Up to rc.20 the
  driver's `close()` is `pool.end()` whoever built the pool, so the scope still
  ends it (`internal/prisma-floor`, on rc.11).
- **From rc.21 the driver ends only a pool it created**, so a handed-in pool
  outlives the scope, and nothing in the starter can end what it never sees.
  The example's spec asserts `ended: false` deliberately: the day Prisma ends
  a handed-in pool again, it goes red and this paragraph is wrong. rc.21 to
  rc.24 therefore have no clean way to size a pool; the answer there is rc.25.

**The budget is the server's, and it is arithmetic nobody enforces.** Each
replica of each deployment holds one pool per client it builds, so
`replicas × pools per process × max`, summed over every deployment on a
server and counted with a rollout's surge, has to stay under `max_connections`
less the reserved ones. An outbox store over the application's client spends
that pool's connections, up to `OUTBOX_CONCURRENCY` at once.

**The size is a constant of the image, and that is a consequence of #497
rather than a second decision.** The arrow is handed `url` and `middleware`
and is not a provider, so it can inject no configuration of its own, and the
starter reads no pool variable. A deployment that must vary the maximum per
environment has no spelling for it today; the reference page says so.

**No `CONCURRENTLY` step** (issue #506). The runner wraps a migration in one
transaction; a non-transactional step is Prisma's to add. The documented
out-of-band procedure leans on two measured runner facts — the postcheck is
tested before the precheck and skips a pre-satisfied operation, and
`createIndex`'s check is `to_regclass(…) IS NOT NULL`, by name only — which is
why it insists on `pg_index.indisvalid`.

**No separate read helper** (issue #499). `tenantPinned` can select a read-only
transaction, but keeps its existing `SqlError` channel. Folding those arms
into the defect channel for a read remains one `mapErrCases` an adapter writes
once, as `examples/order-infrastructure`'s `pinnedOrDefect` does. A second
helper would duplicate that policy under another name.
