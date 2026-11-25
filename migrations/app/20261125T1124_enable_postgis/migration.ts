#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0c0734babd6eeb868fee1f281ca96963022475611560e9f170f465daa35f8599/contract';
import endContract from '../../snapshots/0c0734babd6eeb868fee1f281ca96963022475611560e9f170f465daa35f8599/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      rawSql({
        id: 'extension.postgis',
        label: 'Enable PostGIS extension',
        operationClass: 'additive',
        target: {
          id: 'postgres',
          details: {
            objectType: 'dependency',
            name: 'postgis',
          },
        },
        precheck: [],
        execute: [
          {
            description: 'Enable PostGIS extension if not already installed',
            sql: 'CREATE EXTENSION IF NOT EXISTS postgis',
          },
        ],
        postcheck: [
          {
            description: 'Verify PostGIS extension is enabled',
            sql: "SELECT 1 FROM pg_extension WHERE extname = 'postgis'",
          },
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
