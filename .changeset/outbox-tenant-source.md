---
"@btravstack/outbox": minor
---

**Breaking:** the relay's tenants are a port, `OutboxTenants`, rather than
the `tenants` option of `outbox()` and `outboxRuntime()`. A root that provides
none does not compile. The relay asks the port when it starts and again every
`OUTBOX_TENANTS_REFRESH_MS` (default `10000`, at least `1000`; pinned by
`tenantsRefreshMs`), so a tenant created while the process runs is served
without a rollout.

- `configuredOutboxTenants({ tenants? })` is the list as before:
  `OUTBOX_TENANTS`, or the list pinned at the call.
- `prismaOutboxTenants(db, list)` on `@btravstack/outbox/prisma` reads every
  page of a `@btravstack/prisma/rls` `tenantListing`. The relay's role needs
  `EXECUTE` on the listing's function, which its migration grants, and nothing
  else.
- A tenant the source no longer lists is served until a sweep finds nothing
  pending for it, so a fact committed with its removal still goes out and a
  refused one stays on the lag check. Its published rows are no longer pruned
  afterwards.
- A source that answers `Err` or defects stops nothing: the known tenants keep
  being served, the failure is an `outbox` / `tenants` error on `Observers`,
  and the `outbox` health check reports `the tenant source did not answer`
  until the next answer.

**Breaking for dashboards:** `btravstack.tenant_id` is no longer an attribute
of `btravstack.outbox.operations`. The tenant count is now the data's, so the
id is a detail, on the publish span and the error lines only.

Migration: move the list from the module to a provider beside the store and
the publisher. `OUTBOX_TENANTS` is read as before.

```ts
// Before
Module("Relay")({
  imports: [outbox({ tenants: ["acme"] })],
  provides: [store, publisher],
});

// After
Module("Relay")({
  imports: [outbox()],
  provides: [store, publisher, configuredOutboxTenants({ tenants: ["acme"] })],
});
```
