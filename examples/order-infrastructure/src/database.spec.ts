import { runHealthChecks } from "@btravstack/core";
import { tryQuery } from "@btravstack/prisma/result";
import { tenantPinned } from "@btravstack/prisma/rls";
import { OkAsync, fromSafePromise } from "unthrown";
import { describe, expect, inject } from "vitest";

import { it } from "./__tests__/test-fixtures.js";

describe("the database a scope opens", () => {
  it("serves a burst of transactions larger than its pool, from its first statement", async ({
    freshScope,
  }) => {
    // GIVEN a freshly opened scope, and more concurrent transactions than its pool of ten
    const burst = 25;

    // WHEN every transaction runs its first statement at once
    const committed = await freshScope((db) =>
      fromSafePromise(
        Promise.allSettled(
          Array.from({ length: burst }, () =>
            db.transaction((tx) => tx.query(db.raw.sql`SELECT 1`.affectedCount().build())),
          ),
        ).then((settled) => settled.filter(({ status }) => status === "fulfilled").length),
      ),
    );

    // THEN all of them committed: the contract marker was verified before any of them took a connection
    expect(committed).toBeOkWith(burst);
  });

  it("refuses to open as the role that ran the migrations", async ({ freshScope }) => {
    // GIVEN the URL of the bootstrap superuser, which owns every table it migrated
    const owner = inject("__ORDERS_OWNER_DATABASE_URL__");

    // WHEN a scope is opened as that role
    const opened = await freshScope(() => OkAsync(undefined), owner);

    // THEN the boot is refused: every policy would admit every row for it
    expect(opened).toBeErrWith(
      expect.objectContaining({
        _tag: "RowSecurityBypassed",
        database: "FreshDatabase",
        role: "btravstack",
        bypass: "superuser",
        tables: expect.arrayContaining(['orders."order"', 'orders."outboxMessage"']),
      }),
    );
  });

  it("opens as the application role, which row security applies to", async ({ freshScope }) => {
    // GIVEN the application role's URL, a role that neither owns nor bypasses anything
    // WHEN a scope is opened as that role
    const opened = await freshScope(() => OkAsync("opened"));

    // THEN it opens
    expect(opened).toBeOkWith("opened");
  });
});

describe("a pool the application bounds", () => {
  it("refuses the statement that exceeds it once its connection timeout has passed", async ({
    boundedScope,
    holding,
  }) => {
    // GIVEN a scope over a pool pinned to two connections, both held by open transactions
    // WHEN a third statement asks for one
    const exceeded = await boundedScope(({ db }) =>
      fromSafePromise(
        holding(db, () =>
          tryQuery(() => db.runtime().query(db.raw.sql`SELECT 1`.affectedCount().build())),
        ),
      ),
    );

    // THEN it is refused while they still hold, rather than queued behind them, as a defect
    expect(exceeded).toBeOkWith(
      expect.toBeDefectWith(expect.objectContaining({ kind: "sql_connection" })),
    );
  });

  it("reports the database unhealthy while every connection is held", async ({
    boundedScope,
    holding,
  }) => {
    // GIVEN the same pool, with both of its connections held
    // WHEN the health checks that scope contributed are run
    const report = await boundedScope(({ db, checks }) =>
      fromSafePromise(holding(db, () => runHealthChecks(checks))).flatMap((answered) => answered),
    );

    // THEN the probe waited for a connection no longer than the pool allows, and said so
    expect(report).toBeOkWith({
      status: "unhealthy",
      components: [
        { name: "BoundedDatabase", status: "unhealthy", reason: "the database did not answer" },
      ],
    });
  });

  it("leaves a pool the application handed in open when the scope closes", async ({ handed }) => {
    // GIVEN a client handed a pool the application built, rather than a URL
    // WHEN a scope opens over it and closes
    const opened = await handed.scope(() => OkAsync("opened"));

    // THEN the pool outlives the scope: this train's driver ends only a pool it created
    expect({ opened, ended: handed.ended() }).toEqual({
      opened: expect.toBeOkWith("opened"),
      ended: false,
    });
  });
});

describe("a statement PostgreSQL cancels or will not serve for now", () => {
  it.for([
    { refusal: "lock_not_available", sqlState: "55P03" },
    { refusal: "query_canceled", sqlState: "57014" },
    { refusal: "deadlock_detected", sqlState: "40P01" },
    { refusal: "serialization_failure", sqlState: "40001" },
  ] as const)(
    "reaches the defect channel carrying $sqlState for $refusal",
    async ({ refusal, sqlState }, { refused }) => {
      // GIVEN a server that will answer the statement with that condition
      // WHEN it runs with nothing listed
      const failed = await refused(refusal);

      // THEN it is a defect whose cause still names the condition
      expect(failed).toBeDefectWith(expect.objectContaining({ sqlState }));
    },
  );

  it("arrives modeled when the caller lists its SQLSTATE", async ({ refused }) => {
    // GIVEN a snapshot a concurrent writer will invalidate
    // WHEN it runs with the serialization failure listed
    const failed = await refused("serialization_failure", { raises: ["40001"] });

    // THEN it is a value the caller can match and retry on, not a defect
    expect(failed).toBeErrWith(
      expect.objectContaining({ _tag: "RaisedException", sqlState: "40001" }),
    );
  });
});

describe("an exception the database raises on purpose", () => {
  it("arrives modeled when its SQLSTATE is listed", async ({ db }) => {
    // GIVEN a guard refusing in a class of the application's own, as a trigger would
    // WHEN it runs with that code listed
    const refused = await tryQuery(
      () =>
        db
          .runtime()
          .query(
            db.raw
              .sql`DO $$ BEGIN RAISE EXCEPTION 'quantity is frozen' USING ERRCODE = 'OR001'; END $$`
              .affectedCount()
              .build(),
          ),
      { raises: ["OR001"] },
    );

    // THEN it is the modeled arm, carrying the code and the message the RAISE wrote
    expect(refused).toBeErrWith(
      expect.objectContaining({
        _tag: "RaisedException",
        sqlState: "OR001",
        message: expect.stringContaining("quantity is frozen"),
      }),
    );
  });

  it("arrives modeled from inside a pinned transaction too", async ({ db, tenant }) => {
    // GIVEN the same guard, reached from a tenant's pinned unit of work
    // WHEN it runs with that code listed
    const refused = await tenantPinned(
      db,
      tenant,
      (tx) =>
        tx.query(
          db.raw
            .sql`DO $$ BEGIN RAISE EXCEPTION 'quantity is frozen' USING ERRCODE = 'OR001'; END $$`
            .affectedCount()
            .build(),
        ),
      { raises: ["OR001"] },
    );

    // THEN the transaction's rejection is qualified the same way
    expect(refused).toBeErrTagged("RaisedException");
  });

  it("is a defect when its SQLSTATE is not listed", async ({ db }) => {
    // GIVEN the same guard
    // WHEN it runs with nothing listed
    const failed = await tryQuery(() =>
      db
        .runtime()
        .query(
          db.raw
            .sql`DO $$ BEGIN RAISE EXCEPTION 'quantity is frozen' USING ERRCODE = 'OR001'; END $$`
            .affectedCount()
            .build(),
        ),
    );

    // THEN it stays on the defect channel, as every unmodeled SQLSTATE does
    expect(failed).toBeDefectWith(expect.objectContaining({ sqlState: "OR001" }));
  });
});
