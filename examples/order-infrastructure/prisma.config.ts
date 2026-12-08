// Prisma 8 config.
//
// `db` here is the **migration** connection, and it is the CLI's alone:
// planning and applying a migration needs a real database to diff against,
// while the application itself reaches the same database through its own
// `DATABASE_URL` read by `@btravstack/prisma`. There is no fallback: a
// migration aimed at an unnamed database is a mistake worth failing on rather
// than a scratch file to silently fill.
//
// `DATABASE_URL` is what a deployment sets before running `pnpm db:migrate`,
// and it is what `src/global-setup.ts` sets to the shared test server before
// running the very same command.

import { definePrismaConfig } from "@prisma/cli-engine";
import { defineConfig, postgres18, postgresDriver } from "@prisma/orm-postgres/config";

export default definePrismaConfig({
  orm: defineConfig({
    // The capabilities the contract requires, listed where the contract is
    // written: without them the emit defaults to the newest PostgreSQL
    // version's and the driver's, and Prisma 8.0 refuses the default.
    contract: {
      path: "./src/prisma/contract.prisma",
      requiredCapabilities: [...postgres18, ...postgresDriver],
    },
    db: { connection: process.env["DATABASE_URL"] ?? "" },
    migrations: { dir: "prisma/migrations" },
  }),
});
