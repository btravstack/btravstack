#!/usr/bin/env -S node
import { Migration, MigrationCLI, sql } from "@prisma/orm-postgres/migration";

import type { Contract as Start } from "../../snapshots/4b60740002ba4c67c34da0e3f8ac0b96755ffde944253d3caf80bdf57d63ed7a/contract";
import startContract from "../../snapshots/4b60740002ba4c67c34da0e3f8ac0b96755ffde944253d3caf80bdf57d63ed7a/contract.json" with { type: "json" };
import type { Contract as End } from "../../snapshots/fb291bcbcad06ea54655f1c73d91a0b86dd201a1a331234203db1bce2fff9dd6/contract";
import endContract from "../../snapshots/fb291bcbcad06ea54655f1c73d91a0b86dd201a1a331234203db1bce2fff9dd6/contract.json" with { type: "json" };

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createIndex({
        schema: "orders",
        table: "outboxMessage",
        index: "outboxMessage_pending_2c59043b",
        columns: ["tenantId", "id"],
        extras: { where: sql`"publishedAt" IS NULL` },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
