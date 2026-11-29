import { Config, Env } from "@btravstack/config";
import {
  HealthCheckFailed,
  HealthChecks,
  Observers,
  noObserverMember,
  observe,
  type Operation,
  type Settle,
} from "@btravstack/core";
import { Module, Port, Provider, type PortClassOf } from "@btravstack/di";
import { TaggedError, fromPromise, fromSafePromise, type AsyncResult } from "unthrown";

import { queryObserver, type SqlMiddlewareLike } from "./instrument.js";

/**
 * All this starter needs of a client: a raw lane to probe with, and a runtime
 * to run the probe on and to close.
 *
 * A Prisma 8 client satisfies it structurally. Both members are part of the
 * contract rather than optional because every client has them, and a probe that
 * has to feature-detect its own client cannot report the difference between
 * "the database is down" and "this client cannot be asked".
 */
export type PrismaLike = {
  /**
   * The raw lane, required to EXIST and deliberately not described further.
   *
   * Spelling its signature out here would refuse every real client: a
   * parameter is contravariant, and the genuine `raw.sql` takes the target's
   * own interpolation union and its own row-spec type, both of which are
   * narrower than anything this package — which cannot see a contract — could
   * name. `unknown` on the property still requires it to be there, which is
   * what makes a client with no raw lane a compile error.
   */
  readonly raw: { readonly sql: unknown };
  /**
   * Required to exist, and read through the same cast for the same reason: the
   * real `execute` takes the contract's own plan type.
   */
  readonly runtime: unknown;
};

/**
 * The probe's own view of a client, reached by a cast for the reason above:
 * the real plan and statistics types are the contract's, and the only thing
 * this package does with either is build one statement and run it.
 */
type Probeable = {
  readonly raw: {
    readonly sql: (strings: TemplateStringsArray) => {
      readonly affectedCount: () => { readonly build: () => unknown };
      readonly returnsRow: (spec: Readonly<Record<string, string>>) => {
        readonly build: () => unknown;
      };
    };
  };
  readonly runtime: () => {
    readonly query: (plan: unknown) => Promise<unknown>;
    readonly close: () => Promise<void>;
  };
};

/** The one place the cast above is spelled. */
const probeable = (db: PrismaLike): Probeable => db as unknown as Probeable;

// `SELECT 1` terminated by `affectedCount()` rather than by a row spec: the
// statement still runs, so the server has to answer — a pooled client reports
// connected while the server behind it is gone — and nothing decodes a row, so
// the probe needs no codec the application's contract may not have registered.
const probe = (db: PrismaLike): Promise<unknown> =>
  probeable(db)
    .runtime()
    .query(probeable(db).raw.sql`SELECT 1`.affectedCount().build());

/** Why row-level security does not apply to the role, as {@link RowSecurityBypassed} names it. */
export type RowSecurityBypass = "superuser" | "bypassrls" | "owner";

type Exemption = {
  readonly role: string;
  readonly relation: string;
  readonly bypass: RowSecurityBypass;
};

// One row per row-secured table the role is exempt from. `pg_has_role(…,
// 'USAGE')` rather than `relowner = current_user`: a member inheriting the
// owner's privileges bypasses the policy exactly as the owner does.
const exemptions = (db: PrismaLike): Promise<readonly Exemption[]> =>
  probeable(db)
    .runtime()
    .query(
      probeable(db).raw
        .sql`SELECT current_user::text AS role, c.oid::regclass::text AS relation, CASE WHEN r.rolsuper THEN 'superuser' WHEN r.rolbypassrls THEN 'bypassrls' ELSE 'owner' END AS bypass FROM pg_class c JOIN pg_roles r ON r.rolname = current_user WHERE c.relrowsecurity AND (r.rolsuper OR r.rolbypassrls OR (NOT c.relforcerowsecurity AND pg_has_role(current_user, c.relowner, 'USAGE'))) ORDER BY 2`
        .returnsRow({ role: "pg/text@1", relation: "pg/text@1", bypass: "pg/text@1" })
        .build(),
    ) as Promise<readonly Exemption[]>;

/**
 * The role the client connected as is exempt from row-level security on a
 * table that has it enabled: a superuser, a role with `BYPASSRLS`, or the
 * owner of a table whose security is not `FORCE`d — which Prisma 8 cannot
 * declare, so every table a migration created qualifies for the role that ran
 * it. Every policy would admit every row, so the boot is refused rather than
 * served without isolation. `tables` are the ones it would bypass; the URL is
 * never carried.
 */
export class RowSecurityBypassed extends TaggedError("RowSecurityBypassed")<{
  readonly database: string;
  readonly role: string;
  readonly bypass: RowSecurityBypass;
  readonly tables: readonly string[];
}> {}

/**
 * The database did not answer when the scope opened. Carries the database's
 * name and the driver's own failure, never the URL, which holds credentials.
 */
export class DatabaseUnreachable extends TaggedError("DatabaseUnreachable")<{
  readonly database: string;
  readonly cause: unknown;
}> {}

/** What the starter hands {@link PrismaOptions.client}. */
export type PrismaBinding = {
  /** `DATABASE_URL`, read through `Config` rather than by the application. */
  readonly url: string;
  /**
   * The starter's own middleware — the statement hooks of every supported
   * Prisma train, reporting every query to `Observers`. Spread it into the
   * client's `middleware` array beside any of the application's own.
   */
  readonly middleware: readonly SqlMiddlewareLike[];
};

/** What {@link prismaDatabase} is handed. */
export type PrismaOptions<C extends PrismaLike> = {
  /**
   * Builds the client from what the starter bound.
   *
   * This is the one thing the starter cannot own: a Prisma 8 client is typed by
   * the application's own emitted `Contract` and constructed from its own
   * `contract.json`, so there is no client type to ship. Building it here is
   * what makes the returned type exactly the one the application will hold.
   *
   * @example
   * ```ts
   * import { contractFromJson } from "@prisma/orm-postgres/static";
   *
   * const contract = contractFromJson<Contract>(contractJson);
   * prismaDatabase("OrderDatabase")({
   *   client: ({ url, middleware }) =>
   *     postgres({ contract, url, middleware }),
   * });
   * ```
   */
  readonly client: (binding: PrismaBinding) => C;
};

/**
 * A Prisma client whose pool is the application scope's.
 *
 * Returns a module carrying the three pieces a composition root needs and
 * nothing more: the `config` provider binding the connection string, the `port`
 * the client is reached through, and the resourceful provider that opens it and
 * closes it again.
 *
 * **The database answers before the scope is handed out**: opening runs the
 * health check's probe, so a pool is verified before any unit uses it, and a
 * database that does not answer fails the boot with
 * {@link DatabaseUnreachable}.
 *
 * **Row-level security has to apply to the role it connected as.** Where any
 * table has it enabled, a role that is a superuser, has `BYPASSRLS`, or owns
 * such a table without `FORCE` fails the boot with {@link RowSecurityBypassed}.
 * A database with no row-secured table passes as it is. The health check does
 * not repeat it: a role does not change under a running pool.
 *
 * **The pool closes on every exit path**, including a boot that fails after
 * this provider ran — that is what makes it resourceful rather than a plain
 * value. `runtime().close()` ends the pool; Prisma dials again lazily on the
 * next statement, which is why no spec asserts that a released client refuses
 * to query.
 *
 * **Migrations are not run here.** A deployment runs `prisma db migrate`
 * against this same URL *before the process starts*; an application that
 * migrates itself at boot races every other replica.
 */
export const prismaDatabase =
  <const N extends string>(name: N) =>
  <C extends PrismaLike>({ client }: PrismaOptions<C>) => {
    const config = Config.provider(`${name}Config`)(
      Config.object({ url: Config.string("DATABASE_URL") }),
    );

    // A CAST, not a class expression, and this is the same TS4023 that shapes
    // `OrpcRouterPort`: a class expression's type expands di's brand keys into
    // a consumer's declaration emit, where they cannot be named. Spelling the
    // port through `PortClassOf` keeps the emitted type nameable. Without it,
    // `pnpm build` fails here — measured, not anticipated.
    const DatabasePort = Port(name) as PortClassOf<N, C>;

    // Before the client is handed out, so no burst meets an unverified pool.
    // A failed probe closes the pool itself: `release` runs only for what was acquired.
    const verified = (db: C): AsyncResult<C, DatabaseUnreachable | RowSecurityBypassed> =>
      fromPromise(
        probe(db)
          .then(() => exemptions(db))
          .then((exempt) =>
            exempt[0] === undefined
              ? db
              : Promise.reject(
                  new RowSecurityBypassed({
                    database: name,
                    role: exempt[0].role,
                    bypass: exempt[0].bypass,
                    tables: exempt.map(({ relation }) => relation),
                  }),
                ),
          )
          // `finally`, so the probe's failure is what rejects even when closing fails too.
          .catch((cause: unknown) =>
            probeable(db)
              .runtime()
              .close()
              .finally(() => Promise.reject(cause)),
          ),
        (cause: unknown) =>
          cause instanceof RowSecurityBypassed
            ? cause
            : new DatabaseUnreachable({ database: name, cause }),
      ) as AsyncResult<C, DatabaseUnreachable | RowSecurityBypassed>;

    // Pinned to `string` for THIS call alone. `Provider` reads a port's service
    // type through `PortInstance<string, infer S>`, and while `N` is still a
    // generic parameter that inference defers and `S` lands on `never`. The
    // returned `port` keeps the literal `N`, so a consumer still sees its own
    // port id.
    const port = DatabasePort as PortClassOf<string, C>;

    // Instrumentation is a MIDDLEWARE the application spreads into its own
    // client, not a wrapper applied here. Prisma 8 has no `$extends` to layer
    // one over a built client, and it needs none: `middleware` is a
    // construction option, and a statement hook sees every query on both
    // lanes — the ORM's and the SQL builder's — which is more than the v7
    // `$allModels` wrapper ever did.
    const clientProvider = Provider(port)({
      inject: { settings: config.port, observers: Observers },
      acquire: ({
        settings,
        observers,
      }): AsyncResult<C, DatabaseUnreachable | RowSecurityBypassed> =>
        // `Promise.resolve().then(...)` rather than `Promise.resolve(client(...))`:
        // the factory runs INSIDE the promise either way for the second form's
        // argument, which is evaluated first — measured, `postgres()` throws
        // `StructuredError: Postgres URL must be a valid URL` synchronously for
        // a URL `Config.string` accepted as non-blank. Built eagerly, that
        // throw escapes an `AsyncResult` whose channel says `never`.
        //
        // The cast is because `C` is only constrained by `PrismaLike`, so
        // unthrown's `NotThenable` guard cannot prove a client is not a
        // promise. It is whatever the application's `client` arrow returned.
        (
          fromSafePromise(
            Promise.resolve().then(() =>
              client({
                url: settings.url,
                middleware: [queryObserver(observers as readonly ((o: Operation) => Settle)[])],
              }),
            ),
          ) as AsyncResult<C, never>
        ).flatMap(verified),
      release: (db: C) => probeable(db).runtime().close(),
    });

    const healthCheck = Provider.member(HealthChecks)({
      inject: { db: port, observers: Observers },
      sync: ({ db, observers }) => ({
        name,
        check: () =>
          fromPromise(probe(db), (cause: unknown) => {
            // The driver's words name hosts and roles, and `/healthz` is served
            // off the loopback interface: they go to the observers instead.
            observe(observers as readonly ((o: Operation) => Settle)[], {
              component: "database",
              name: "health",
              attributes: {},
              traced: false,
            })({ outcome: "error", cause });
            return new HealthCheckFailed({ reason: "the database did not answer" });
          }).map((): void => undefined),
      }),
    });

    // A MODULE, not three loose pieces. An application writes
    // `imports: [database]` and reads `database.port`; the config provider and
    // the resourceful provider are never its business, which is the bargain
    // `cache({ adapter })` already makes.
    const database = Module(name)({
      needs: [Env],
      provides: [config, noObserverMember, clientProvider, healthCheck],
      exports: [DatabasePort, HealthChecks],
    });

    // The port rides the module because it is minted from `name` HERE, so an
    // application has no other handle on it — the counterpart of
    // `@btravstack/cache` exporting a fixed `Cache` class it never has to mint.
    // The cast is what carries BOTH halves: `Object.assign` over a conditional
    // first argument widens to the added property alone, dropping the module's
    // own shape.
    return Object.assign(database, { port: DatabasePort }) as typeof database & {
      readonly port: PortClassOf<N, C>;
    };
  };
