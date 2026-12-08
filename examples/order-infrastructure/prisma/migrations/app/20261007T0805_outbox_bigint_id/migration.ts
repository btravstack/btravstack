#!/usr/bin/env -S node
import { Migration, MigrationCLI, rawSql } from "@prisma/orm-postgres/migration";

import type { Contract as End } from "../../snapshots/2ba34dcb268eb6981c4c53aa57e14515ae70e38a6648205ea7f02e1ce64996ea/contract";
import endContract from "../../snapshots/2ba34dcb268eb6981c4c53aa57e14515ae70e38a6648205ea7f02e1ce64996ea/contract.json" with { type: "json" };
import type { Contract as Start } from "../../snapshots/b30da6379f225a33f7fd3102caec3c216c20983d65db70ca5b7518bd65ed679b/contract";
import startContract from "../../snapshots/b30da6379f225a33f7fd3102caec3c216c20983d65db70ca5b7518bd65ed679b/contract.json" with { type: "json" };

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.alterColumnType({
        schema: "orders",
        table: "outboxMessage",
        column: "id",
        options: {
          qualifiedTargetType: "int8",
          formatTypeExpected: "bigint",
          rawTargetTypeForLabel: "int8",
        },
      }),
      // The column alone is not enough: `SERIAL` created its sequence `AS
      // integer`, which still stops at 2^31 - 1 under an int8 column.
      rawSql({
        id: "alterSequence.outboxMessage.id",
        label: 'Widen the sequence behind "outboxMessage"."id" to bigint',
        operationClass: "widening",
        target: {
          id: "postgres",
        },
        precheck: [
          {
            description: 'ensure "outboxMessage"."id" is backed by a sequence',
            sql: `SELECT pg_get_serial_sequence('"orders"."outboxMessage"', 'id') IS NOT NULL AS "result"`,
          },
        ],
        execute: [
          {
            description: "alter the sequence to bigint",
            sql: `DO $$ BEGIN EXECUTE format('ALTER SEQUENCE %s AS bigint', pg_get_serial_sequence('"orders"."outboxMessage"', 'id')); END $$`,
          },
        ],
        postcheck: [
          {
            description: "verify the sequence is bigint",
            sql: `SELECT EXISTS (SELECT 1 FROM pg_sequence WHERE seqrelid = pg_get_serial_sequence('"orders"."outboxMessage"', 'id')::regclass AND seqtypid = 'bigint'::regtype) AS "result"`,
          },
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
