import { readFile } from "node:fs/promises";

import { Env } from "@btravstack/config";
import { Observers, type Operation, type Settle, type Settled } from "@btravstack/core";
import { Module, Provider } from "@btravstack/di";
import { prismaDatabase } from "@btravstack/prisma";
import { tenantPinned } from "@btravstack/prisma/rls";
import postgres from "@prisma/orm-postgres/runtime";
import { Err, fromSafePromise, TaggedError } from "unthrown";
import { describe, expect } from "vitest";

import { it } from "./__tests__/test-fixtures.js";
import type { Contract } from "./prisma/contract.js";
import contractJson from "./prisma/contract.json" with { type: "json" };

class OutOfStock extends TaggedError("OutOfStock")<{ readonly orderId: string }> {}

describe("the oldest Prisma train @btravstack/prisma supports", () => {
  it.for(["read committed", "repeatable read", "serializable"] as const)(
    "establishes a read-only %s transaction before pinning on the floor client",
    async (isolationLevel, { db }) => {
      // GIVEN
      const tenant = crypto.randomUUID();

      // WHEN
      const modes = await tenantPinned(
        db,
        tenant,
        (tx) =>
          tx.query(
            db.raw
              .sql`SELECT current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS "readOnly", current_setting('app.tenant_id') AS tenant`
              .returnsRow({ isolation: "pg/text@1", readOnly: "pg/text@1", tenant: "pg/text@1" })
              .build(),
          ),
        { isolationLevel, readOnly: true },
      );

      // THEN
      expect(modes).toBeOkWith([{ isolation: isolationLevel, readOnly: "on", tenant }]);
    },
  );

  it.for([
    {
      failure: "a refusal",
      settled: { tag: "Ok", value: expect.objectContaining({ tag: "Err" }) },
    },
    { failure: "a defect", settled: { tag: "Defect" } },
  ])(
    "rolls back earlier writes when the work answers $failure on the floor client",
    async ({ failure, settled }, { db, statements }) => {
      // GIVEN
      const tenant = crypto.randomUUID();
      const order = { tenantId: tenant, orderId: crypto.randomUUID(), quantity: 3 };

      // WHEN
      const answered = await tenantPinned(db, tenant, (tx) =>
        fromSafePromise(async () => tx.orm.orders.Order.create(order)).flatMap(() =>
          failure === "a refusal"
            ? Err(new OutOfStock({ orderId: order.orderId }))
            : fromSafePromise(() => Promise.reject(new Error("a bug after the first write"))),
        ),
      );
      const stored = await tenantPinned(db, tenant, (tx) =>
        tx.orm.orders.Order.where({ tenantId: tenant }).first(),
      );

      // THEN the write is gone, and no statement was observed failing
      expect({
        answered,
        stored,
        failed: statements.filter((statement) => statement.outcome === "error"),
      }).toEqual({
        answered: expect.objectContaining(settled),
        stored: expect.toBeOkWith(null),
        failed: [],
      });
    },
  );

  it("verifies a database migrated by the history released under it, unedited", async ({
    floor,
  }) => {
    // GIVEN the released history, applied by the floor CLI's `db migrate`
    const released = JSON.parse(
      await readFile(new URL("../prisma/migrations/app/refs/db.json", import.meta.url), "utf8"),
    ) as { readonly hash: string };

    // WHEN the deployment's check runs
    const verified = await floor.prisma("db", "verify");

    // THEN the marker is still the released one, and the schema matches it
    expect(verified).toEqual(
      expect.objectContaining({
        ok: true,
        marker: expect.objectContaining({ storageHash: released.hash }),
      }),
    );
  });

  it("bounds a pool the application built and ends it with the scope", async ({
    floor,
    handed,
  }) => {
    // GIVEN the starter over a floor client handed a pool of two connections,
    // which is how this train sizes one: its `poolOptions` take no maximum
    const database = prismaDatabase("FloorBoundedDatabase")({ client: handed.client });
    const root = Module("BoundedRoot")({
      imports: [database],
      provides: [Provider(Env)({ inject: {}, value: { DATABASE_URL: floor.url } })],
      exports: [database.port],
    });

    // WHEN both connections are held, a third statement asks for one, and the scope closes
    const exceeded = await Module.scoped(root, (ctx) => {
      const db = ctx.get(database.port);
      const release = Promise.withResolvers<void>();
      const holders = [0, 1].map(() => {
        const held = Promise.withResolvers<void>();
        const done = db.transaction(async (tx) => {
          await tx.query(db.raw.sql`SELECT 1`.affectedCount().build());
          held.resolve();
          await release.promise;
        });
        return { held: held.promise, done };
      });
      return fromSafePromise(
        Promise.all(holders.map(({ held }) => held))
          .then(() => db.runtime().query(db.raw.sql`SELECT 1`.affectedCount().build()))
          .then(
            () => "answered",
            (cause: unknown) => cause,
          )
          .finally(() => {
            release.resolve();
          })
          .then((third) => Promise.all(holders.map(({ done }) => done)).then(() => third)),
      );
    });

    // THEN the third was refused at the pool's own timeout, and the starter's release ended the pool
    expect({ exceeded, ended: handed.ended() }).toEqual({
      exceeded: expect.toBeOkWith(
        expect.objectContaining({ message: "timeout exceeded when trying to connect" }),
      ),
      ended: true,
    });
  });

  it("boots over the floor client and observes every statement", async ({ floor }) => {
    // GIVEN the starter over an rc.11 client, as a role row security applies to
    const operations: (Operation & Settled)[] = [];
    const record =
      (operation: Operation): Settle =>
      (settled) => {
        operations.push({ ...operation, ...settled });
      };
    const database = prismaDatabase("FloorDatabase")({
      client: ({ url, middleware }) => postgres<Contract>({ contractJson, url, middleware }),
    });
    const root = Module("Root")({
      imports: [database],
      provides: [
        Provider(Env)({ inject: {}, value: { DATABASE_URL: floor.url } }),
        Provider.member(Observers)({ inject: {}, value: record }),
      ],
      exports: [database.port],
    });

    // WHEN a unit reads through the ORM
    const found = await Module.scoped(root, (ctx) =>
      fromSafePromise(
        ctx.get(database.port).orm.orders.Customer.where({ tenantId: "floor" }).first(),
      ),
    );

    // THEN the boot's two checks and the read were each observed as a query
    // that opened before the driver ran and settled after it
    expect({ found, operations }).toEqual({
      found: expect.toBeOkWith(null),
      operations: [
        expect.objectContaining({ component: "database", name: "query", outcome: "ok" }),
        expect.objectContaining({ component: "database", name: "query", outcome: "ok" }),
        expect.objectContaining({
          component: "database",
          name: "query",
          outcome: "ok",
          details: { sql: expect.stringContaining("customer") },
        }),
      ],
    });
  });
});
