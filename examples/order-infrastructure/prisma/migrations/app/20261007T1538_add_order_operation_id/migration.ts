#!/usr/bin/env -S node
import { Migration, MigrationCLI, col } from "@prisma/orm-postgres/migration";

import type { Contract as Start } from "../../snapshots/523d87c03c264bec5a72d38370f3758a08549064a9b5baa501bb03910f5675f0/contract";
import startContract from "../../snapshots/523d87c03c264bec5a72d38370f3758a08549064a9b5baa501bb03910f5675f0/contract.json" with { type: "json" };
import type { Contract as End } from "../../snapshots/684233b17f4ba1eda1a667b7cb8c3fdae7b43759237d89a21b43f883adc0c31a/contract";
import endContract from "../../snapshots/684233b17f4ba1eda1a667b7cb8c3fdae7b43759237d89a21b43f883adc0c31a/contract.json" with { type: "json" };

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: "orders",
        table: "order",
        column: col("operationId", "text", { codecRef: { codecId: "pg/text@1" } }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
