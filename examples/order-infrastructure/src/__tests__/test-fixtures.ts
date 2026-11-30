import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { Env } from "@btravstack/config";
import type { ConfigInvalid } from "@btravstack/config";
import {
  HealthChecks,
  Observers,
  type HealthCheck,
  type Operation,
  type Settled,
} from "@btravstack/core";
import { Module, Provider, type ServiceOf } from "@btravstack/di";
import type { CustomerRepository, OrderRepository } from "@btravstack/example-order-application";
import { TenantId, placeOrder, type Order } from "@btravstack/example-order-domain";
import type { OutboxStoreService } from "@btravstack/outbox";
import { prismaOutboxStore } from "@btravstack/outbox/prisma";
import {
  prismaDatabase,
  type DatabaseUnreachable,
  type RowSecurityBypassed,
} from "@btravstack/prisma";
import {
  tryQuery,
  type QualifyOptions,
  type RaisedException,
  type SqlError,
} from "@btravstack/prisma/result";
import { tenantListing, tenantPinned, type TenantListing } from "@btravstack/prisma/rls";
import postgres, { type PostgresBindingOptions } from "@prisma/orm-postgres/runtime";
import { fromSafePromise, type AsyncResult } from "unthrown";
import { uuidv7 } from "uuidv7";
import { inject, test } from "vitest";

import { contract, OrderDatabase, OrderDatabaseModule } from "../database.js";
import {
  openDatabase,
  prismaCustomerRepository,
  prismaOrderRepository,
  decodeOrderPayload,
  type OrderDatabaseClient,
  type OrderPayload,
} from "../index.js";

/**
 * The driver's pool, as the client's `pg` option types it. Kept out of every
 * fixture's type: this workspace installs no `pg`, so an exported type could
 * not name its class.
 */
type DriverPool = Extract<
  NonNullable<PostgresBindingOptions["pg"]>,
  { readonly totalCount: number }
>;

/** What PostgreSQL answers a statement it cancels or will not serve for now, by condition name. */
export type Refusal =
  | "lock_not_available"
  | "query_canceled"
  | "deadlock_detected"
  | "serialization_failure";

type Scoped<S> = <A>(
  work: (scope: S) => AsyncResult<A, never>,
) => AsyncResult<A, ConfigInvalid | DatabaseUnreachable | RowSecurityBypassed>;

export type PersistenceFixtures = {
  readonly preciseEvent: Temporal.Instant;
  /**
   * A client on the shared PostgreSQL database, already migrated by
   * `src/global-setup.ts`. It is the SAME database every other test in the
   * repository uses — nothing is created, truncated or dropped per test,
   * because nothing needs to be: `tenant` is what separates them.
   */
  readonly db: OrderDatabaseClient;
  /**
   * The same client, named for what the row-security specs use it as: the
   * application role connecting with nothing pinned. Every statement through
   * it reaches `Order`'s policy with `current_setting('app.tenant_id', true)`
   * unset.
   */
  readonly raw: OrderDatabaseClient;
  readonly snapshotDb: OrderDatabaseClient;
  /** A client the starter booted, and every statement its observers saw settle. */
  readonly observedDb: {
    readonly db: OrderDatabaseClient;
    readonly statements: () => readonly (Operation & Settled)[];
  };
  /**
   * This test's tenant, and nobody else's. A UUID, so it is unique across
   * spec files and across the workspaces running concurrently — which is the
   * whole trick: a shared database costs one migration for the run instead of
   * one per test, and isolation comes from the tenant column rather than from
   * a database nobody else can see.
   *
   * The repository below is BUILT for it, the way a unit builds one, so no
   * call names a tenant and none can name another's.
   */
  readonly tenant: TenantId;
  /** A second tenant on the same database, for the specs that assert across the boundary. */
  readonly otherTenant: TenantId;
  readonly repository: ServiceOf<OrderRepository>;
  /** The same adapter bound to `otherTenant`, so a cross-tenant spec writes through a real one. */
  readonly otherRepository: ServiceOf<OrderRepository>;
  readonly customers: ServiceOf<CustomerRepository>;
  /** `@btravstack/outbox`'s store over this application's own table — what the relay claims from. */
  readonly outbox: OutboxStoreService;
  /** An outbox row's payload as `prismaOrderRepository` encoded it. */
  readonly decoded: (payload: string | null) => OrderPayload;
  /**
   * The same store over a pool whose every session the server ends after
   * 200 ms idle inside a transaction — the setting that, unlifted, frees a
   * claim's lock while its publisher is still working.
   */
  readonly impatientOutbox: OutboxStoreService;
  /**
   * The same store over a pool of its own, and a way to end every session that
   * pool holds — the database losing a claiming session mid-batch.
   */
  readonly severable: {
    readonly outbox: OutboxStoreService;
    readonly sever: () => Promise<void>;
  };
  readonly anOrder: (id: string, quantity: number) => Order;
  /**
   * Puts a customer in this test's tenant. Straight through the client, past
   * the port, because the port is read-only by design: this application
   * registers nobody, so a row written by something else is exactly what it
   * reads.
   */
  readonly aCustomer: (id: string, name: string) => Promise<void>;
  /**
   * A scope `prismaDatabase` just opened, whose pool gives up on a connection
   * after 2 s, not 20 — as the application role unless `url` names another.
   */
  readonly freshScope: <A>(
    work: (db: OrderDatabaseClient) => AsyncResult<A, never>,
    url?: string,
  ) => AsyncResult<A, ConfigInvalid | DatabaseUnreachable | RowSecurityBypassed>;
  /**
   * A scope `prismaDatabase` opened over a pool the application pinned to two
   * connections, giving up on a third after 300 ms, with the health members
   * that scope contributed.
   */
  readonly boundedScope: Scoped<{
    readonly db: OrderDatabaseClient;
    readonly checks: readonly HealthCheck[];
  }>;
  /**
   * A scope `prismaDatabase` opened over a client handed a pool of two
   * connections the application built by hand, from the driver Prisma itself
   * resolves, and whether that pool has been ended since.
   */
  readonly handed: {
    readonly scope: Scoped<OrderDatabaseClient>;
    readonly ended: () => boolean;
  };
  /** Runs `work` while two open transactions each hold a connection of `db`'s pool. */
  readonly holding: <A>(db: OrderDatabaseClient, work: () => PromiseLike<A>) => Promise<A>;
  /**
   * Provokes `refusal` on the real server — the timeouts through `SET LOCAL`,
   * the deadlock through crossed advisory locks, the serialization failure
   * through a concurrent update under a pinned repeatable-read snapshot — and
   * answers as `tryQuery` and `tenantPinned` qualify it, `raises` included.
   */
  readonly refused: (
    refusal: Refusal,
    options?: QualifyOptions<string>,
  ) => AsyncResult<unknown, SqlError | RaisedException>;
  readonly listing: {
    readonly declaration: TenantListing;
    readonly app: OrderDatabaseClient;
    readonly admin: OrderDatabaseClient;
    readonly schema: string;
    readonly owner: string;
    readonly outsider: string;
  };
};

export const it = test.extend<PersistenceFixtures>({
  // oxlint-disable-next-line no-empty-pattern -- Vitest requires destructuring; this fixture has no fixture dependencies
  snapshotDb: async ({}, use) => {
    const root = Module("SnapshotDatabase")({
      imports: [OrderDatabaseModule],
      provides: [
        Provider(Env)({ inject: {}, value: { DATABASE_URL: inject("__ORDERS_DATABASE_URL__") } }),
      ],
      exports: [OrderDatabase],
    });
    (await Module.scoped(root, (ctx) => fromSafePromise(use(ctx.get(OrderDatabase))))).getOrThrow();
  },
  // oxlint-disable-next-line no-empty-pattern -- Vitest requires destructuring; this fixture has no fixture dependencies
  observedDb: async ({}, use) => {
    const statements: (Operation & Settled)[] = [];
    const root = Module("ObservedDatabase")({
      imports: [OrderDatabaseModule],
      provides: [
        Provider(Env)({ inject: {}, value: { DATABASE_URL: inject("__ORDERS_DATABASE_URL__") } }),
        Provider.member(Observers)({
          inject: {},
          value: (operation) => (settled) => {
            statements.push({ ...operation, ...settled });
          },
        }),
      ],
      exports: [OrderDatabase],
    });
    (
      await Module.scoped(root, (ctx) =>
        fromSafePromise(use({ db: ctx.get(OrderDatabase), statements: () => statements })),
      )
    ).getOrThrow();
  },
  preciseEvent: async ({ db, tenant }, use) => {
    const occurredAt = Temporal.Instant.from("2026-10-26T12:00:00.123456Z");
    const inserted = await tenantPinned(db, tenant, (tx) =>
      tx.orm.orders.OutboxMessage.create({
        tenantId: tenant,
        kind: "precise-time",
        subjectId: "a",
        payload: null,
        occurredAt: occurredAt.toString(),
      }),
    );
    inserted.getOrThrow();
    await use(occurredAt);
  },

  listing: async ({ db }, use) => {
    const admin: OrderDatabaseClient = postgres({
      contract,
      url: inject("__ORDERS_OWNER_DATABASE_URL__"),
    });
    const suffix = uuidv7().replaceAll("-", "");
    const schema = `listing_${suffix}`;
    const owner = `listing_owner_${suffix}`;
    const outsider = `listing_other_${suffix}`;
    const declaration = tenantListing({
      schema,
      table: "records",
      tenantColumn: "organization",
      name: "tenant_ids",
      owner,
      role: "orders_app",
    }).getOrThrow();
    const sql = (text: string) => admin.raw.sql(Object.assign([text], { raw: [text] }));
    await admin
      .runtime()
      .execute(
        sql(`CREATE ROLE "${owner}" NOLOGIN NOSUPERUSER NOBYPASSRLS`).affectedCount().build(),
      );
    await admin
      .runtime()
      .execute(
        sql(`CREATE ROLE "${outsider}" NOLOGIN NOSUPERUSER NOBYPASSRLS`).affectedCount().build(),
      );
    await admin
      .runtime()
      .execute(sql(`CREATE SCHEMA "${schema}" AUTHORIZATION "${owner}"`).affectedCount().build());
    await admin
      .runtime()
      .execute(
        sql(`CREATE TABLE "${schema}".records (organization text, secret text NOT NULL)`)
          .affectedCount()
          .build(),
      );
    await admin
      .runtime()
      .execute(
        sql(`ALTER TABLE "${schema}".records ENABLE ROW LEVEL SECURITY`).affectedCount().build(),
      );
    await admin
      .runtime()
      .execute(
        sql(`ALTER TABLE "${schema}".records FORCE ROW LEVEL SECURITY`).affectedCount().build(),
      );
    await admin
      .runtime()
      .execute(
        sql(
          `CREATE POLICY tenant_rows ON "${schema}".records FOR ALL TO orders_app USING (organization = current_setting('app.tenant_id', true)) WITH CHECK (organization = current_setting('app.tenant_id', true))`,
        )
          .affectedCount()
          .build(),
      );
    await admin
      .runtime()
      .execute(
        sql(`GRANT SELECT, INSERT, UPDATE, DELETE ON "${schema}".records TO orders_app`)
          .affectedCount()
          .build(),
      );
    await admin
      .runtime()
      .execute(sql(`GRANT USAGE ON SCHEMA "${schema}" TO "${outsider}"`).affectedCount().build());
    await admin
      .runtime()
      .execute(
        sql(
          `INSERT INTO "${schema}".records VALUES ('acme', 'private-a'), ('acme', 'private-b'), ('other', 'private-c'), (NULL, 'unassigned')`,
        )
          .affectedCount()
          .build(),
      );
    const migrator = `listing_migrator_${suffix}`;
    await admin
      .runtime()
      .execute(
        sql(`CREATE ROLE "${migrator}" NOLOGIN NOSUPERUSER NOBYPASSRLS`).affectedCount().build(),
      );
    await admin
      .runtime()
      .execute(
        sql(`GRANT "${owner}" TO "${migrator}" WITH SET TRUE, INHERIT FALSE`)
          .affectedCount()
          .build(),
      );
    await admin
      .runtime()
      .execute(
        sql(`GRANT USAGE, CREATE ON SCHEMA "${schema}" TO "${migrator}" WITH GRANT OPTION`)
          .affectedCount()
          .build(),
      );
    await admin
      .runtime()
      .execute(
        sql(`ALTER TABLE "${schema}".records OWNER TO "${migrator}"`).affectedCount().build(),
      );
    await admin
      .runtime()
      .execute(sql(`CREATE DOMAIN "${schema}".text AS pg_catalog.text`).affectedCount().build());
    await admin.transaction(async (tx) => {
      await tx.execute(sql(`SET LOCAL ROLE "${migrator}"`).affectedCount().build());
      await tx.execute(
        sql(`SET LOCAL search_path = "${schema}", pg_catalog`).affectedCount().build(),
      );
      for (const check of declaration.migration.precheck) {
        const rows = await tx.query(sql(check.sql).returnsRow({ result: "pg/bool@1" }).build());
        assert.equal(rows[0]?.result, true, check.description);
      }
      for (const step of declaration.migration.execute)
        await tx.execute(sql(step.sql).affectedCount().build());
      for (const check of declaration.migration.postcheck) {
        const rows = await tx.query(sql(check.sql).returnsRow({ result: "pg/bool@1" }).build());
        assert.equal(rows[0]?.result, true, check.description);
      }
    });
    await use({ declaration, app: db, admin, schema, owner, outsider });
    await admin.runtime().close();
  },
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures require a destructuring pattern; this one depends on no other fixture
  db: async ({}, use) => {
    // `.get()` compiles only on a `Result<T, never>`, which is exactly what
    // `openDatabase` returns — and it panics on a Defect, which is what a test
    // wants from a database that would not open.
    const db = (await openDatabase(inject("__ORDERS_DATABASE_URL__"))).get();
    await use(db);
    await db.runtime().close();
  },

  raw: async ({ db }, use) => {
    await use(db);
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  tenant: async ({}, use) => {
    await use(TenantId(uuidv7()));
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  otherTenant: async ({}, use) => {
    await use(TenantId(uuidv7()));
  },

  repository: async ({ db, tenant }, use) => {
    await use(prismaOrderRepository(db, tenant));
  },

  otherRepository: async ({ db, otherTenant }, use) => {
    await use(prismaOrderRepository(db, otherTenant));
  },

  customers: async ({ db }, use) => {
    await use(prismaCustomerRepository(db));
  },

  outbox: async ({ db }, use) => {
    await use(prismaOutboxStore(db, { schema: "orders" }));
  },

  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures require a destructuring pattern; this one depends on no other fixture
  decoded: async ({}, use) => {
    await use(decodeOrderPayload);
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  impatientOutbox: async ({}, use) => {
    // libpq's `options` sets the timeout on every session this pool opens,
    // which is the configuration a deployment's role or database carries.
    const url = new URL(inject("__ORDERS_DATABASE_URL__"));
    url.searchParams.set("options", "-c idle_in_transaction_session_timeout=200");
    const db = (await openDatabase(url.toString())).get();
    // Outside a transaction: a fresh client verifies its contract marker on first use, over
    // a second connection, and a claim paying for that idles past the timeout before its lift.
    await db.runtime().query(db.raw.sql`SELECT 1 AS one`.returnsRow({ one: "pg/int4@1" }).build());
    await use(prismaOutboxStore(db, { schema: "orders" }));
    await db.runtime().close();
  },

  severable: async ({ db }, use) => {
    // Named so the spec can find its sessions: a role may end its own backends.
    const name = `severable-${uuidv7()}`;
    const url = new URL(inject("__ORDERS_DATABASE_URL__"));
    url.searchParams.set("application_name", name);
    const own = (await openDatabase(url.toString())).get();
    await own
      .runtime()
      .query(own.raw.sql`SELECT 1 AS one`.returnsRow({ one: "pg/int4@1" }).build());
    await use({
      outbox: prismaOutboxStore(own, { schema: "orders" }),
      sever: async () => {
        await db
          .runtime()
          .query(
            db.raw
              .sql`SELECT count(pg_terminate_backend(pid))::text AS ended FROM pg_stat_activity WHERE application_name = ${name}`
              .returnsRow({ ended: "pg/text@1" })
              .build(),
          );
      },
    });
    await own.runtime().close();
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  anOrder: async ({}, use) => {
    await use((id, quantity) => placeOrder(id, quantity).getOrThrow());
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  freshScope: async ({}, use) => {
    const database = prismaDatabase("FreshDatabase")({
      client: ({ url, middleware }): OrderDatabaseClient =>
        postgres({
          contract,
          url,
          middleware,
          poolOptions: { connectionTimeoutMillis: 2_000 },
        }),
    });
    const rootAt = (url: string) =>
      Module("FreshScope")({
        imports: [database],
        provides: [Provider(Env)({ inject: {}, value: { DATABASE_URL: url } })],
        exports: [database.port],
      });
    await use((work, url = inject("__ORDERS_DATABASE_URL__")) =>
      Module.scoped(rootAt(url), (ctx) => work(ctx.get(database.port))),
    );
  },

  aCustomer: async ({ db, tenant }, use) => {
    await use(async (id, name) => {
      await db.orm.orders.Customer.create({ tenantId: tenant, customerId: id, name });
    });
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  boundedScope: async ({}, use) => {
    const database = prismaDatabase("BoundedDatabase")({
      client: ({ url, middleware }): OrderDatabaseClient =>
        postgres({
          contract,
          url,
          middleware,
          poolOptions: { max: 2, connectionTimeoutMillis: 300 },
        }),
    });
    const root = Module("BoundedScope")({
      imports: [database],
      provides: [
        Provider(Env)({ inject: {}, value: { DATABASE_URL: inject("__ORDERS_DATABASE_URL__") } }),
      ],
      exports: [database.port, HealthChecks],
    });
    await use((work) =>
      Module.scoped(root, (ctx) =>
        work({ db: ctx.get(database.port), checks: ctx.get(HealthChecks) }),
      ),
    );
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  handed: async ({}, use) => {
    const facade = createRequire(import.meta.resolve("@prisma/orm-postgres/runtime"));
    const { Pool } = createRequire(facade.resolve("@prisma/orm-target-postgres/driver/runtime"))(
      "pg",
    ) as {
      readonly Pool: new (config: {
        readonly connectionString: string;
        readonly max: number;
        readonly connectionTimeoutMillis: number;
      }) => DriverPool;
    };
    const pool = new Pool({
      connectionString: inject("__ORDERS_DATABASE_URL__"),
      max: 2,
      connectionTimeoutMillis: 2_000,
    });
    const database = prismaDatabase("HandedDatabase")({
      client: ({ middleware }): OrderDatabaseClient => postgres({ contract, pg: pool, middleware }),
    });
    const root = Module("HandedScope")({
      imports: [database],
      provides: [
        Provider(Env)({ inject: {}, value: { DATABASE_URL: inject("__ORDERS_DATABASE_URL__") } }),
      ],
      exports: [database.port],
    });
    await use({
      scope: (work) => Module.scoped(root, (ctx) => work(ctx.get(database.port))),
      ended: () => pool.ended,
    });
    // Whoever ends it first wins, and a pool refuses to end twice.
    if (!pool.ended) await pool.end();
  },

  // oxlint-disable-next-line no-empty-pattern -- see above
  holding: async ({}, use) => {
    await use(async (db, work) => {
      const release = Promise.withResolvers<void>();
      const holders = [0, 1].map(() => {
        const held = Promise.withResolvers<void>();
        const done = db.transaction(async (tx) => {
          await tx.query(db.raw.sql`SELECT 1`.affectedCount().build());
          held.resolve();
          await release.promise;
        });
        done.catch(held.reject);
        return { held: held.promise, done };
      });
      try {
        await Promise.all(holders.map(({ held }) => held));
        return await work();
      } finally {
        release.resolve();
        await Promise.allSettled(holders.map(({ done }) => done));
      }
    });
  },

  refused: async ({ db, tenant, repository, anOrder }, use) => {
    const lock = (name: string) =>
      db.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${name}))`.affectedCount().build();
    const lockNotAvailable = async (): Promise<void> => {
      const name = uuidv7();
      const held = Promise.withResolvers<void>();
      const release = Promise.withResolvers<void>();
      const holder = db.transaction(async (tx) => {
        await tx.query(lock(name));
        held.resolve();
        await release.promise;
      });
      try {
        await held.promise;
        await db.transaction(async (tx) => {
          await tx.query(db.raw.sql`SET LOCAL lock_timeout = 50`.affectedCount().build());
          await tx.query(lock(name));
        });
      } finally {
        release.resolve();
        await holder;
      }
    };
    const queryCanceled = (): Promise<void> =>
      db.transaction(async (tx) => {
        await tx.query(db.raw.sql`SET LOCAL statement_timeout = 50`.affectedCount().build());
        await tx.query(db.raw.sql`SELECT pg_sleep(5)`.affectedCount().build());
      });
    const deadlockDetected = async (): Promise<unknown> => {
      const first = { name: uuidv7(), held: Promise.withResolvers<void>() };
      const second = { name: uuidv7(), held: Promise.withResolvers<void>() };
      const crossing = (mine: typeof first, theirs: typeof first) =>
        db.transaction(async (tx) => {
          await tx.query(lock(mine.name));
          mine.held.resolve();
          await theirs.held.promise;
          await tx.query(lock(theirs.name));
        });
      // Both settle before the victim's rejection is handed on, so the survivor is not left running.
      const settled = await Promise.allSettled([crossing(first, second), crossing(second, first)]);
      return Promise.all(
        settled.map((outcome) =>
          outcome.status === "fulfilled" ? outcome.value : Promise.reject(outcome.reason),
        ),
      );
    };
    const quantity = (value: number) =>
      db.raw.sql`UPDATE orders."order" SET quantity = ${value} WHERE "tenantId" = ${tenant}`
        .affectedCount()
        .build();
    await use((refusal, options) =>
      // Outside a transaction first: a fresh client verifies its contract marker on first use,
      // and PostgreSQL refuses an isolation level set after that query.
      fromSafePromise(
        Promise.resolve(db.runtime().query(db.raw.sql`SELECT 1`.affectedCount().build())).then(
          async () => {
            if (refusal === "serialization_failure")
              (
                await repository.save(anOrder("0199a1e0-0000-7000-8000-000000000711", 3))
              ).getOrThrow();
          },
        ),
      ).flatMap(() =>
        refusal === "serialization_failure"
          ? tenantPinned(
              db,
              tenant,
              async (tx) => {
                await tx.orm.orders.Order.all().toArray();
                (
                  await tenantPinned(db, tenant, (writer) => writer.query(quantity(4)))
                ).getOrThrow();
                await tx.query(quantity(5));
              },
              { ...options, isolationLevel: "repeatable read" },
            )
          : tryQuery(
              {
                lock_not_available: lockNotAvailable,
                query_canceled: queryCanceled,
                deadlock_detected: deadlockDetected,
              }[refusal],
              options,
            ),
      ),
    );
  },
});
