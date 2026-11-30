/**
 * The compile-time half of the seam: `outbox()` owes exactly the three ports
 * an application must answer — where the rows are, what publishing one means,
 * and whose facts it relays — and a root that forgets any does not compile. It
 * reads `Clock` too, which `start` seeds; a bare `Module.scoped` graph provides
 * it itself.
 *
 * Type-checked by this package's `typecheck` script, never executed.
 */
import { Env } from "@btravstack/config";
import { Clock, HealthChecks, runMain, systemClock, type StartEnvironment } from "@btravstack/core";
import { Module, Provider } from "@btravstack/di";
import { OkAsync, TaggedError, type AsyncResult } from "unthrown";

import { memoryOutboxStore } from "./memory.js";
import { OutboxPublisher, OutboxStore } from "./outbox.js";
import { prismaOutboxTenants } from "./prisma.js";
import { outbox, outboxRuntime, OutboxRuntime } from "./relay.js";
import { configuredOutboxTenants, OutboxTenants } from "./tenants.js";

const env = Provider(Env)({ inject: {}, value: {} });
const clock = Provider(Clock)({ inject: {}, value: systemClock });
const store = Provider(OutboxStore)({ inject: {}, value: memoryOutboxStore() });
const publisher = Provider(OutboxPublisher)({
  inject: {},
  value: { publish: () => OkAsync() },
});
const tenants = configuredOutboxTenants({ tenants: ["acme"] });

const Wired = Module("Wired")({
  imports: [outbox()],
  provides: [env, clock, store, publisher, tenants],
  exports: [HealthChecks],
});
const _wired = Module.scoped(Wired, () => OkAsync());

const Unpublished = Module("Unpublished")({
  imports: [outbox()],
  provides: [env, clock, store, tenants],
  exports: [HealthChecks],
});
// @ts-expect-error — UNSATISFIED DEPENDENCIES: nothing provides `OutboxPublisher`.
const _unpublished = Module.scoped(Unpublished, () => OkAsync());

const Storeless = Module("Storeless")({
  imports: [outbox()],
  provides: [env, clock, publisher, tenants],
  exports: [HealthChecks],
});
// @ts-expect-error — UNSATISFIED DEPENDENCIES: nothing provides `OutboxStore`.
const _storeless = Module.scoped(Storeless, () => OkAsync());

// A relay nobody told its tenants is refused, rather than built serving none.
const Tenantless = Module("Tenantless")({
  imports: [outbox()],
  provides: [env, clock, store, publisher],
  exports: [HealthChecks],
});
// @ts-expect-error — UNSATISFIED DEPENDENCIES: nothing provides `OutboxTenants`.
const _tenantless = Module.scoped(Tenantless, () => OkAsync());

// The list moved to its own provider, so the relay's options no longer take it.
// @ts-expect-error — 'tenants' does not exist in type 'OutboxOptions'.
outbox({ tenants: ["acme"] });

void _wired;
void _unpublished;
void _storeless;
void _tenantless;

const Standalone = Module("Standalone")({
  imports: [outboxRuntime()],
  provides: [store, publisher, tenants],
  exports: [OutboxRuntime, HealthChecks],
});
void runMain(Standalone, { signals: false, probes: false });

const StandaloneTenantless = Module("StandaloneTenantless")({
  imports: [outboxRuntime()],
  provides: [store, publisher],
  exports: [OutboxRuntime, HealthChecks],
});
// @ts-expect-error — UNSATISFIED DEPENDENCIES: nothing provides `OutboxTenants`.
void runMain(StandaloneTenantless, { signals: false, probes: false });

// The configured list reads `OUTBOX_TENANTS` unless it is pinned at the call.
const Configured = Module("Configured")({
  imports: [outboxRuntime()],
  provides: [store, publisher, configuredOutboxTenants()],
  exports: [OutboxRuntime, HealthChecks],
});
const _named: StartEnvironment<typeof Configured> = { OUTBOX_TENANTS: "acme,globex" };
// @ts-expect-error — `OUTBOX_TENANTS` is required when no list is pinned.
const _unnamed: StartEnvironment<typeof Configured> = {};
// @ts-expect-error — a pinned list reads no variable, so naming one is a mistake.
const _pinned: StartEnvironment<typeof Standalone> = { OUTBOX_TENANTS: "acme" };

void _named;
void _unnamed;
void _pinned;

// A source of the application's own models whatever tagged error it likes.
class DirectoryDown extends TaggedError("DirectoryDown") {}
const _own = Provider(OutboxTenants)({
  inject: {},
  value: { list: (): AsyncResult<readonly string[], DirectoryDown> => OkAsync(["acme"]) },
});
const _bare = Provider(OutboxTenants)({
  inject: {},
  // @ts-expect-error — a source answers an `AsyncResult`, never a bare array.
  value: { list: () => ["acme"] },
});

// `tenantListing(…).list`'s shape: a client it reads, a cursor, a tagged error.
declare const client: { readonly raw: { readonly sql: unknown }; readonly runtime: unknown };
declare const list: (
  db: { readonly raw: { readonly sql: unknown }; readonly runtime: unknown },
  after?: string,
) => AsyncResult<readonly string[], DirectoryDown>;
const _listed = Provider(OutboxTenants)({
  inject: {},
  value: prismaOutboxTenants(client, list),
});
// @ts-expect-error — the listing must be able to read the client it is handed.
prismaOutboxTenants({ raw: { sql: undefined } }, list);

void _own;
void _bare;
void _listed;
