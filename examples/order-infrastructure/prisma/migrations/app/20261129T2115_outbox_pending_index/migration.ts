#!/usr/bin/env -S node
import { Migration, MigrationCLI, sql } from "@prisma/orm-postgres/migration";

import type { Contract as Start } from "../../snapshots/825c736102bf93936e4342ba6551e6af179a30c5ae1bbc526e350e8219c5aa15/contract";
import startContract from "../../snapshots/825c736102bf93936e4342ba6551e6af179a30c5ae1bbc526e350e8219c5aa15/contract.json" with { type: "json" };
import type { Contract as End } from "../../snapshots/922b0204bcd72347d02d719d634f3116b06697c0d4f1e41099eef35f024fd9a2/contract";
import endContract from "../../snapshots/922b0204bcd72347d02d719d634f3116b06697c0d4f1e41099eef35f024fd9a2/contract.json" with { type: "json" };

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
