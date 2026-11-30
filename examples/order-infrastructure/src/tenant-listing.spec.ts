import { prismaOutboxTenants } from "@btravstack/outbox/prisma";
import { tryQuery } from "@btravstack/prisma/result";
import { tenantListing, tenantPinned } from "@btravstack/prisma/rls";
import { fromSafePromise } from "unthrown";
import { describe, expect } from "vitest";

import { it } from "./__tests__/test-fixtures.js";

describe("tenant listing under forced row security", () => {
  it("bounds discovery and resumes after the last ID without duplicates", async ({ listing }) => {
    // GIVEN more tenant IDs than one page can hold
    const { admin, app, schema, declaration } = listing;
    const sql = `INSERT INTO "${schema}".records SELECT 'tenant-' || lpad(n::text, 3, '0'), 'private' FROM generate_series(1, 205) n`;
    await admin.runtime().execute(
      admin.raw
        .sql(Object.assign([sql], { raw: [sql] }))
        .affectedCount()
        .build(),
    );

    // WHEN each bounded page supplies the next cursor
    const first = (await declaration.list(app)).getOrThrow();
    const second = (await declaration.list(app, first.at(-1))).getOrThrow();
    const third = (await declaration.list(app, second.at(-1))).getOrThrow();
    const last = (await declaration.list(app, third.at(-1))).getOrThrow();

    // THEN all distinct IDs are visited once and discovery terminates
    expect({
      sizes: [first.length, second.length, third.length, last.length],
      ids: [...first, ...second, ...third],
    }).toEqual({
      sizes: [100, 100, 7, 0],
      ids: [
        "acme",
        "other",
        ...Array.from({ length: 205 }, (_, i) => `tenant-${String(i + 1).padStart(3, "0")}`),
      ],
    });
  });

  it("answers the outbox relay every tenant, and one onboarded since it last asked", async ({
    listing,
  }) => {
    // GIVEN more tenant IDs than one page can hold, and the relay's source
    // reading them as the application role
    const { admin, app, schema, declaration } = listing;
    const insert = (rows: string) => {
      const sql = `INSERT INTO "${schema}".records ${rows}`;
      return fromSafePromise(
        admin.runtime().execute(
          admin.raw
            .sql(Object.assign([sql], { raw: [sql] }))
            .affectedCount()
            .build(),
        ),
      );
    };
    const source = prismaOutboxTenants(app, declaration.list);

    // WHEN the relay asks, a tenant is onboarded, and it asks again
    const asked = await insert(
      `SELECT 'tenant-' || lpad(n::text, 3, '0'), 'private' FROM generate_series(1, 205) n`,
    )
      .flatMap(() => source.list())
      .flatMap((before) =>
        insert(`VALUES ('zeta', 'private')`)
          .flatMap(() => source.list())
          .map((after) => ({
            before: before.length,
            onboarded: after.filter((id) => !before.includes(id)),
          })),
      );

    // THEN every page was read, and the new tenant needed no restart to be seen
    expect(asked).toBeOkWith({ before: 207, onboarded: ["zeta"] });
  });

  it.for([150000, 160000])(
    "requires owner-assumption permission with version branch %i",
    async (version, { listing }) => {
      // GIVEN an ordinary role without membership in the function owner
      const { admin, schema, owner, outsider } = listing;
      const declaration = tenantListing({
        schema,
        table: "records",
        tenantColumn: "organization",
        name: "another_listing",
        owner,
        role: "orders_app",
      }).getOrThrow();
      const sql = (text: string) => admin.raw.sql(Object.assign([text], { raw: [text] }));
      const check = declaration.migration.precheck[0]!;
      const checkAsMigrator = () =>
        admin.transaction(async (tx) => {
          await tx.execute(sql(`SET LOCAL ROLE "${outsider}"`).affectedCount().build());
          // Exercise both privilege vocabularies on the shared PostgreSQL server.
          const branch = check.sql.replaceAll(
            "pg_catalog.current_setting('server_version_num')::pg_catalog.int4",
            String(version),
          );
          return tx.query(sql(branch).returnsRow({ result: "pg/bool@1" }).build());
        });

      // WHEN SET membership is provisioned between the two checks
      const before = await checkAsMigrator();
      await admin
        .runtime()
        .execute(sql(`GRANT "${owner}" TO "${outsider}" WITH SET TRUE`).affectedCount().build());
      const after = await checkAsMigrator();

      // THEN preflight refuses before ownership transfer can fail, and accepts afterwards
      expect({ before, after }).toEqual({ before: [{ result: false }], after: [{ result: true }] });
    },
  );

  it.for(["PUBLIC", "inherited", "table-owner"])(
    "rejects effective payload access through %s",
    async (source, { listing }) => {
      // GIVEN a listing whose owner originally has tenant-column access only
      const { admin, declaration, schema, owner, outsider } = listing;
      const commands =
        source === "table-owner"
          ? [`ALTER TABLE "${schema}".records OWNER TO "${owner}"`]
          : source === "PUBLIC"
            ? [`GRANT SELECT ON "${schema}".records TO PUBLIC`]
            : [
                `GRANT SELECT (secret) ON "${schema}".records TO "${outsider}"`,
                `GRANT "${outsider}" TO "${owner}" WITH INHERIT TRUE`,
              ];
      const sql = (text: string) => admin.raw.sql(Object.assign([text], { raw: [text] }));
      const pending = tenantListing({
        schema,
        table: "records",
        tenantColumn: "organization",
        name: "pending_listing",
        owner,
        role: "orders_app",
      }).getOrThrow();

      // WHEN payload privileges are added and both installation checks run
      for (const command of commands)
        await admin.runtime().execute(sql(command).affectedCount().build());
      const checks = [];
      for (const check of [pending.migration.precheck[0]!, declaration.migration.postcheck[0]!])
        checks.push(
          await admin.runtime().query(sql(check.sql).returnsRow({ result: "pg/bool@1" }).build()),
        );

      // THEN neither a new installation nor an existing one is accepted
      expect(checks).toEqual([[{ result: false }], [{ result: false }]]);
    },
  );

  it("rejects a same-name overload with defaulted arguments", async ({ listing }) => {
    // GIVEN an overload that makes a one-argument call ambiguous
    const { admin, schema, declaration, owner } = listing;
    const sql = (text: string) => admin.raw.sql(Object.assign([text], { raw: [text] }));
    await admin
      .runtime()
      .execute(
        sql(
          `CREATE FUNCTION "${schema}".tenant_ids(text, integer DEFAULT 0) RETURNS SETOF text LANGUAGE sql AS 'SELECT $1'`,
        )
          .affectedCount()
          .build(),
      );
    await admin
      .runtime()
      .execute(
        sql(
          `CREATE FUNCTION "${schema}".pending_listing(text, integer DEFAULT 0) RETURNS SETOF text LANGUAGE sql AS 'SELECT $1'`,
        )
          .affectedCount()
          .build(),
      );
    const pending = tenantListing({
      schema,
      table: "records",
      tenantColumn: "organization",
      name: "pending_listing",
      owner,
      role: "orders_app",
    }).getOrThrow();

    // WHEN preflight and installed-object checks inspect all same-name functions
    const checks = [];
    for (const check of [pending.migration.precheck[0]!, declaration.migration.postcheck[0]!])
      checks.push(
        await admin.runtime().query(sql(check.sql).returnsRow({ result: "pg/bool@1" }).build()),
      );

    // THEN an unused exact signature cannot hide a conflicting overload
    expect(checks).toEqual([[{ result: false }], [{ result: false }]]);
  });

  it("rejects schema CREATE through a SET-only role", async ({ listing }) => {
    // GIVEN an application role with no inherited schema CREATE
    const { admin, schema, owner, outsider, declaration } = listing;
    const sql = (text: string) => admin.raw.sql(Object.assign([text], { raw: [text] }));
    const pending = tenantListing({
      schema,
      table: "records",
      tenantColumn: "organization",
      name: "pending_listing",
      owner,
      role: "orders_app",
    }).getOrThrow();

    // WHEN that caller can assume a different role with CREATE on this isolated schema
    await admin
      .runtime()
      .execute(sql(`GRANT CREATE ON SCHEMA "${schema}" TO "${outsider}"`).affectedCount().build());
    await admin
      .runtime()
      .execute(
        sql(`GRANT "${outsider}" TO orders_app WITH SET TRUE, INHERIT FALSE`)
          .affectedCount()
          .build(),
      );
    const inherited = await admin
      .runtime()
      .query(
        sql(`SELECT pg_catalog.has_schema_privilege('orders_app', '${schema}', 'CREATE') AS result`)
          .returnsRow({ result: "pg/bool@1" })
          .build(),
      );
    const precheck = await admin
      .runtime()
      .query(sql(pending.migration.precheck[0]!.sql).returnsRow({ result: "pg/bool@1" }).build());
    const postcheck = await admin
      .runtime()
      .query(
        sql(declaration.migration.postcheck[0]!.sql).returnsRow({ result: "pg/bool@1" }).build(),
      );

    // THEN the non-inherited privilege still blocks both migration checks
    expect({ inherited, precheck, postcheck }).toEqual({
      inherited: [{ result: false }],
      precheck: [{ result: false }],
      postcheck: [{ result: false }],
    });
  });

  it("rejects a function altered to skip NULL input", async ({ listing }) => {
    // GIVEN an installed listing changed to STRICT
    const { admin, app, schema, declaration } = listing;
    const sql = (text: string) => admin.raw.sql(Object.assign([text], { raw: [text] }));
    await admin
      .runtime()
      .execute(sql(`ALTER FUNCTION "${schema}".tenant_ids(text) STRICT`).affectedCount().build());

    // WHEN initial discovery and the installed-object check run
    const firstPage = (await declaration.list(app)).getOrThrow();
    const check = declaration.migration.postcheck[0]!;
    const checked = await admin
      .runtime()
      .query(sql(check.sql).returnsRow({ result: "pg/bool@1" }).build());

    // THEN the silent empty page cannot be accepted as a valid installation
    expect({ firstPage, checked }).toEqual({ firstPage: [], checked: [{ result: false }] });
  });

  it("ignores a caller's temporary table and hostile search path", async ({ listing }) => {
    // GIVEN a caller able to create a temporary table with the same name
    const { app, declaration } = listing;
    const commands = [
      "CREATE TEMP TABLE records (organization text, secret text)",
      "INSERT INTO records VALUES ('attacker', 'fake')",
      "SET LOCAL search_path = pg_temp, public",
    ];

    // WHEN the listing executes on that same connection
    const result = await tryQuery(() =>
      app.transaction(async (tx) => {
        for (const command of commands)
          await tx.execute(
            app.raw
              .sql(Object.assign([command], { raw: [command] }))
              .affectedCount()
              .build(),
          );
        return (
          await declaration.list({
            raw: app.raw,
            runtime: () => ({ query: (plan: never) => tx.query(plan) }),
          })
        ).getOrThrow();
      }),
    );

    // THEN it still reads the fully qualified protected table
    expect(result).toBeOkWith(["acme", "other"]);
  });

  it("rejects a listing whose execution grant was widened to PUBLIC", async ({ listing }) => {
    // GIVEN a previously installed listing
    const { admin, declaration, schema } = listing;
    const grant = `GRANT EXECUTE ON FUNCTION "${schema}".tenant_ids(text) TO PUBLIC`;
    const check = declaration.migration.postcheck[0]!;

    // WHEN its public execution privilege is widened
    const result = await tryQuery(() =>
      admin.runtime().execute(
        admin.raw
          .sql(Object.assign([grant], { raw: [grant] }))
          .affectedCount()
          .build(),
      ),
    ).flatMap(() =>
      tryQuery(() =>
        admin.runtime().query(
          admin.raw
            .sql(Object.assign([check.sql], { raw: [check.sql] }))
            .returnsRow({ result: "pg/bool@1" })
            .build(),
        ),
      ),
    );

    // THEN Prisma cannot consider that privileged object safely installed
    expect(result).toBeOkWith([{ result: false }]);
  });

  it("refuses an applicable restrictive policy instead of silently missing tenants", async ({
    listing,
  }) => {
    // GIVEN a table with its own restrictive tenant predicate
    const { admin, declaration, schema } = listing;
    const sql = `CREATE POLICY restrictive_tenants ON "${schema}".records AS RESTRICTIVE FOR SELECT TO PUBLIC USING (organization = current_setting('app.tenant_id', true))`;
    const check = declaration.migration.postcheck[0]!;

    // WHEN the migration's security requirements are rechecked
    const result = await tryQuery(() =>
      admin.runtime().execute(
        admin.raw
          .sql(Object.assign([sql], { raw: [sql] }))
          .affectedCount()
          .build(),
      ),
    ).flatMap(() =>
      tryQuery(() =>
        admin.runtime().query(
          admin.raw
            .sql(Object.assign([check.sql], { raw: [check.sql] }))
            .returnsRow({ result: "pg/bool@1" })
            .build(),
        ),
      ),
    );

    // THEN an owner-only permissive policy cannot falsely promise a complete list
    expect(result).toBeOkWith([{ result: false }]);
  });

  it("lists distinct non-null IDs across tenants and discovers new data", async ({ listing }) => {
    // GIVEN a listing installed over a forced-RLS table
    const { declaration, app, schema } = listing;
    const statement = `INSERT INTO "${schema}".records VALUES ('new-tenant', 'new-private-data')`;

    // WHEN new data is written after installation and the application lists tenants
    const result = await tenantPinned(app, "new-tenant", (tx) =>
      tx.execute(
        app.raw
          .sql(Object.assign([statement], { raw: [statement] }))
          .affectedCount()
          .build(),
      ),
    ).flatMap(() => declaration.list(app));

    // THEN it sees IDs only, deduplicated, with no static tenant configuration
    expect(result).toBeOkWith(["acme", "new-tenant", "other"]);
  });

  it("leaves ordinary unpinned reads blind to application rows", async ({ listing }) => {
    // GIVEN the same role that can execute the listing
    const { app, schema } = listing;
    const sql = `SELECT organization, secret FROM "${schema}".records`;

    // WHEN it reads the table directly
    const result = await tryQuery(() =>
      app.runtime().query(
        app.raw
          .sql(Object.assign([sql], { raw: [sql] }))
          .returnsRow({ organization: "pg/text@1", secret: "pg/text@1" })
          .build(),
      ),
    );

    // THEN the helper has granted no cross-tenant row access
    expect(result).toBeOkWith([]);
  });

  it("leaves pinned reads scoped to one tenant", async ({ listing }) => {
    // GIVEN an application transaction pinned to one tenant
    const { app, schema } = listing;
    const sql = `SELECT organization, secret FROM "${schema}".records ORDER BY secret`;

    // WHEN it reads with no tenant predicate
    const result = await tenantPinned(app, "acme", (tx) =>
      tx.query(
        app.raw
          .sql(Object.assign([sql], { raw: [sql] }))
          .returnsRow({ organization: "pg/text@1", secret: "pg/text@1" })
          .build(),
      ),
    );

    // THEN only that tenant's payloads are visible
    expect(result).toBeOkWith([
      { organization: "acme", secret: "private-a" },
      { organization: "acme", secret: "private-b" },
    ]);
  });

  it("denies execution to a role receiving only PUBLIC privileges", async ({ listing }) => {
    // GIVEN an unrelated role with schema usage but no execution grant
    const { admin, schema, outsider } = listing;
    const role = `SET LOCAL ROLE "${outsider}"`;
    const call = `SELECT "tenantId" FROM "${schema}".tenant_ids()`;

    // WHEN that role tries the function
    const result = await tryQuery(() =>
      admin.transaction(async (tx) => {
        await tx.execute(
          admin.raw
            .sql(Object.assign([role], { raw: [role] }))
            .affectedCount()
            .build(),
        );
        return tx.query(
          admin.raw
            .sql(Object.assign([call], { raw: [call] }))
            .returnsRow({ tenantId: "pg/text@1" })
            .build(),
        );
      }),
    );

    // THEN public execution has been revoked
    expect(result).toBeErrTagged("NotAuthorized");
  });

  it("gives the function owner no access to payload columns", async ({ listing }) => {
    // GIVEN a dedicated function owner that does not own the table
    const { admin, schema, owner } = listing;
    const role = `SET LOCAL ROLE "${owner}"`;
    const read = `SELECT secret FROM "${schema}".records`;

    // WHEN it tries a wider projection than the listing needs
    const result = await tryQuery(() =>
      admin.transaction(async (tx) => {
        await tx.execute(
          admin.raw
            .sql(Object.assign([role], { raw: [role] }))
            .affectedCount()
            .build(),
        );
        return tx.query(
          admin.raw
            .sql(Object.assign([read], { raw: [read] }))
            .returnsRow({ secret: "pg/text@1" })
            .build(),
        );
      }),
    );

    // THEN even the function owner has only the granted tenant column
    expect(result).toBeErrTagged("NotAuthorized");
  });
});
