import { createRequire } from "node:module";

import { Env } from "@btravstack/config";
import { Observers, type Operation, type Settled } from "@btravstack/core";
import { Module, Provider } from "@btravstack/di";
import { prismaDatabase, type PrismaBinding } from "@btravstack/prisma";
import postgres from "@prisma/orm-postgres/runtime";
import { fromSafePromise } from "unthrown";
import { inject, test } from "vitest";

import { prisma } from "../global-setup.js";
import type { Contract } from "../prisma/contract.js";
import contractJson from "../prisma/contract.json" with { type: "json" };

export type Floor = {
  /** A role row security applies to, on the database `src/global-setup.ts` migrated. */
  readonly url: string;
  /** Runs the floor CLI against that database as its owner, as a deployment does, and answers its result. */
  readonly prisma: (...command: readonly string[]) => Promise<unknown>;
};

type FloorClient = ReturnType<typeof postgres<Contract>>;

/**
 * The driver's pool, as the floor client's `pg` option types it. Kept out of
 * every fixture's type: this workspace installs no `pg`, so an exported type
 * could not name its class.
 */
type DriverPool = Extract<
  NonNullable<Parameters<typeof postgres<Contract>>[0]["pg"]>,
  { readonly totalCount: number }
>;

export const it = test.extend<{
  floor: Floor;
  db: FloorClient;
  /**
   * The `client` arrow of an application on this train that bounds its pool:
   * two connections, giving up on a third after 300 ms, built by hand from the
   * driver Prisma itself resolves. `ended` says whether that pool has been
   * ended since.
   */
  handed: {
    readonly client: (binding: Pick<PrismaBinding, "middleware">) => FloorClient;
    readonly ended: () => boolean;
  };
  /** Every statement `db`'s observers saw settle. */
  statements: (Operation & Settled)[];
}>({
  db: async ({ floor, statements }, use) => {
    const database = prismaDatabase("FloorSnapshotDatabase")({
      client: ({ url, middleware }) => postgres<Contract>({ contractJson, url, middleware }),
    });
    const root = Module("FloorSnapshotRoot")({
      imports: [database],
      provides: [
        Provider(Env)({ inject: {}, value: { DATABASE_URL: floor.url } }),
        Provider.member(Observers)({
          inject: {},
          value: (operation) => (settled) => {
            statements.push({ ...operation, ...settled });
          },
        }),
      ],
      exports: [database.port],
    });
    (await Module.scoped(root, (ctx) => fromSafePromise(use(ctx.get(database.port))))).getOrThrow();
  },
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures require a destructuring pattern; this one depends on no other fixture
  statements: async ({}, use) => {
    await use([]);
  },
  // oxlint-disable-next-line no-empty-pattern -- Vitest fixtures require a destructuring pattern; this one depends on no other fixture
  floor: async ({}, use) => {
    const owner = inject("__PRISMA_FLOOR_OWNER_URL__");
    await use({
      url: inject("__PRISMA_FLOOR_APP_URL__"),
      prisma: (...command) => prisma(owner, ...command),
    });
  },
  handed: async ({ floor }, use) => {
    const { Pool } = createRequire(import.meta.resolve("@prisma/orm-postgres/runtime"))("pg") as {
      readonly Pool: new (config: {
        readonly connectionString: string;
        readonly max: number;
        readonly connectionTimeoutMillis: number;
      }) => DriverPool;
    };
    const pool = new Pool({ connectionString: floor.url, max: 2, connectionTimeoutMillis: 300 });
    await use({
      client: ({ middleware }) => postgres<Contract>({ contractJson, pg: pool, middleware }),
      ended: () => pool.ended,
    });
    // The scope under test ends it on this train, and a pool refuses to end twice.
    if (!pool.ended) await pool.end();
  },
});
