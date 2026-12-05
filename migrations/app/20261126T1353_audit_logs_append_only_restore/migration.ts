#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527/contract';
import endContract from '../../snapshots/a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527/contract';
import startContract from '../../snapshots/a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

/**
 * Restores append-only protection on public.audit_logs.
 * Uses a plain PostgreSQL trigger function with pinned search_path (pg_catalog, pg_temp)
 * and a BEFORE UPDATE OR DELETE trigger on public.audit_logs.
 */
export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override describe() {
    return {
      from: 'a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527',
      to: 'a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527',
      providedInvariants: ['audit_logs.append_only'],
    };
  }

  override get operations() {
    return [
      rawSql({
        id: 'audit_logs_append_only_trigger',
        label: 'Restore append-only trigger on audit_logs',
        operationClass: 'additive',
        target: {
          id: 'postgres',
          details: {
            objectType: 'trigger',
            name: 'prevent_audit_logs_update_delete',
          },
        },
        precheck: [],
        execute: [
          {
            description: 'Create plain trigger function with pinned search_path',
            sql: `
              CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
              RETURNS trigger AS $$
              BEGIN
                RAISE EXCEPTION 'Table % is append-only; % operation forbidden', TG_TABLE_NAME, TG_OP;
              END;
              $$ LANGUAGE plpgsql
              SET search_path = pg_catalog, pg_temp;
            `,
          },
          {
            description: 'Attach BEFORE UPDATE OR DELETE trigger to public.audit_logs',
            sql: `
              DROP TRIGGER IF EXISTS prevent_audit_logs_update_delete ON public.audit_logs;
              CREATE TRIGGER prevent_audit_logs_update_delete
              BEFORE UPDATE OR DELETE ON public.audit_logs
              FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();
            `,
          },
        ],
        postcheck: [
          {
            description: 'Verify append-only trigger exists on public.audit_logs',
            sql: `
              SELECT 1
              FROM pg_trigger t
              JOIN pg_class c ON c.oid = t.tgrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public'
                AND c.relname = 'audit_logs'
                AND t.tgname = 'prevent_audit_logs_update_delete'
                AND NOT t.tgisinternal
            `,
          },
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
