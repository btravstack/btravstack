#!/usr/bin/env -S node
import { Migration, MigrationCLI } from "@prisma/orm-postgres/migration";

import type { Contract as End } from "../../snapshots/4b60740002ba4c67c34da0e3f8ac0b96755ffde944253d3caf80bdf57d63ed7a/contract";
import endContract from "../../snapshots/4b60740002ba4c67c34da0e3f8ac0b96755ffde944253d3caf80bdf57d63ed7a/contract.json" with { type: "json" };
import type { Contract as Start } from "../../snapshots/684233b17f4ba1eda1a667b7cb8c3fdae7b43759237d89a21b43f883adc0c31a/contract";
import startContract from "../../snapshots/684233b17f4ba1eda1a667b7cb8c3fdae7b43759237d89a21b43f883adc0c31a/contract.json" with { type: "json" };

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.enableRowLevelSecurity({ schema: "orders", table: "outboxMessage" }),
      this.createRlsPolicy({
        schema: "orders",
        table: "outboxMessage",
        policy: {
          naming: { kind: "wire", prefix: "outbox_tenant_isolation", hash: "c516f4ff" },
          tableName: "outboxMessage",
          namespaceId: "orders",
          operation: "all",
          roles: [],
          using: "\"tenantId\" = current_setting('app.tenant_id', true)",
          withCheck: "\"tenantId\" = current_setting('app.tenant_id', true)",
          permissive: true,
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
