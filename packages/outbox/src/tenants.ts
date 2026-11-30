import {
  Config,
  type ConfigInvalid,
  type EnvReading,
  type MaybePinned,
  type OptionsAs,
  type Unpinned,
} from "@btravstack/config";
import { Port, Provider } from "@btravstack/di";
import { OkAsync, type AsyncResult } from "unthrown";

/**
 * Whatever tagged error the source models — a database that refused, a
 * directory that timed out. The relay reports it and keeps serving the
 * tenants it already knows, so the type asks for a tag and nothing else.
 */
export type OutboxTenantsUnavailable = { readonly _tag: string };

/** What answers which tenants the relay serves. */
export type OutboxTenantsService = {
  /**
   * Every tenant the relay serves, as of now — the whole set, not a change to
   * it. The relay asks when it starts and again every `tenantsRefreshMs`: a
   * tenant that appears gets a loop of its own, and one that has gone is
   * served until a sweep finds nothing pending for it. An `Err` or a defect
   * changes nothing: the relay keeps the set it last knew, and asks again.
   */
  readonly list: () => AsyncResult<readonly string[], OutboxTenantsUnavailable>;
};

/**
 * Whose facts the relay publishes. An application provides it — from
 * {@link configuredOutboxTenants} for a list fixed at boot,
 * `@btravstack/outbox/prisma`'s `prismaOutboxTenants` for one read from the
 * database, or a source of its own, which is also how relays are sharded.
 */
export class OutboxTenants extends Port("OutboxTenants")<OutboxTenantsService> {}

/** What {@link configuredOutboxTenants} is handed. The field pins the variable named beside it. */
export type ConfiguredOutboxTenantsOptions = {
  /** The tenants the relay serves — `OUTBOX_TENANTS`, comma-separated, required. */
  readonly tenants?: readonly string[] | undefined;
};

/**
 * The relay's tenants as boot configuration: `OUTBOX_TENANTS`, or the list
 * pinned at the call. The set never changes while the process runs, so a new
 * tenant is a configuration change and a rollout.
 *
 * ```ts
 * configuredOutboxTenants({ tenants: ["acme"] });
 * ```
 */
export const configuredOutboxTenants = <
  const O extends ConfiguredOutboxTenantsOptions = Record<never, never>,
>(
  options: O & OptionsAs<O, ConfiguredOutboxTenantsOptions> = {} as never,
): Provider<
  OutboxTenants,
  ConfigInvalid,
  EnvReading<Unpinned<O, "tenants", "OUTBOX_TENANTS">, MaybePinned<O, "tenants", "OUTBOX_TENANTS">>
> => {
  const schema = Config.object({
    tenants: Config.pinned(options.tenants, Config.list("OUTBOX_TENANTS")),
  });
  // Cast for the needs alone: over generic options the schema's own needs
  // type cannot resolve, so the annotation states the variable — required
  // unless pinned.
  return Provider(OutboxTenants)({
    inject: { env: Config.env(schema) },
    make: ({ env }) =>
      Config.parse(
        OutboxTenants.portId,
        schema,
      )(env).map(({ tenants }) => ({ list: () => OkAsync(tenants) })),
  }) as never;
};
