// Simplified additive migration to enforce append‑only audit_logs table
import { rawSql, Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

/**
 * PHASE2A_DESIGN.md § 6.5 – Audit‑log append‑only trigger
 * The design calls for a SECURITY DEFINER function, but managed Postgres (e.g. Neon)
 * does not allow creating roles or changing function ownership. Therefore we use a plain
 * trigger function with a pinned search_path (`pg_catalog, pg_temp`). The application role
 * `reliefgrid_app` is granted only SELECT, INSERT on `public.audit_logs` (no TRUNCATE).
 * This setup is documented in a separate SQL script for DB admins.
 */
export default class M extends Migration<"a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527", "a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527"> {
  override get operations() {
    return [
      rawSql({
        id: 'audit_logs_append_only_trigger',
        label: 'Create append‑only trigger on audit_logs',
        operationClass: 'additive',
        execute: [
          {
            description: 'Create plain trigger function (no SECURITY DEFINER)',
            sql: `
              CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
              RETURNS trigger AS $$
              BEGIN
                RAISE EXCEPTION 'Table % is append‑only; % operation forbidden', TG_TABLE_NAME, TG_OP;
              END;
              $$ LANGUAGE plpgsql
              SET search_path = pg_catalog, pg_temp;
            `,
          },
          {
            description: 'Attach trigger to audit_logs (BEFORE UPDATE OR DELETE)',
            sql: `
              CREATE TRIGGER prevent_audit_logs_update_delete
              BEFORE UPDATE OR DELETE ON public.audit_logs
              FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();
            `,
          },
        ],
      }),
    ];
  }

  override describe() {
    return {
      from: 'a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527',
      to: 'a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527',
    };
  }
}

MigrationCLI.run(import.meta.url, M);
