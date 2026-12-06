#!/usr/bin/env -S node
import type {
  Contract as End,
  Contract as Start,
} from '../../snapshots/5add2f69f53e0c76161625b5f90e2b00812eb9f7242c9aad11addab3b284c6e9/contract';
import endContract from '../../snapshots/5add2f69f53e0c76161625b5f90e2b00812eb9f7242c9aad11addab3b284c6e9/contract.json' with { type: 'json' };
import startContract from '../../snapshots/5add2f69f53e0c76161625b5f90e2b00812eb9f7242c9aad11addab3b284c6e9/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get providedInvariants(): readonly string[] {
    return ['incidents.postgis_geog', 'incident_history.append_only'];
  }

  override get operations() {
    return [
      rawSql({
        id: 'incidents_postgis_geog_and_gist',
        label: 'Add incidents.geog column, backfill, sync trigger, and GiST index',
        operationClass: 'data',
        target: {
          id: 'postgres',
          details: {
            schema: 'public',
            objectType: 'table',
            name: 'incidents',
          },
        },
        precheck: [],
        execute: [
          {
            description: 'Add geography(Point, 4326) column to public.incidents',
            sql: `
              ALTER TABLE "public"."incidents"
              ADD COLUMN IF NOT EXISTS "geog" geography(Point, 4326);
            `,
          },
          {
            description: 'Backfill incidents.geog for existing rows',
            sql: `
              UPDATE "public"."incidents"
              SET "geog" = ST_SetSRID(
                ST_MakePoint("longitude"::double precision, "latitude"::double precision),
                4326
              )::geography
              WHERE "geog" IS NULL;
            `,
          },
          {
            description: 'Create trigger function to keep incidents.geog in sync with latitude/longitude',
            sql: `
              CREATE OR REPLACE FUNCTION public.sync_incident_geog()
              RETURNS trigger AS $$
              BEGIN
                NEW.geog := ST_SetSRID(
                  ST_MakePoint(NEW.longitude::double precision, NEW.latitude::double precision),
                  4326
                )::geography;
                RETURN NEW;
              END;
              $$ LANGUAGE plpgsql
              SET search_path = public, pg_catalog, pg_temp;
            `,
          },
          {
            description: 'Attach BEFORE INSERT OR UPDATE trigger to public.incidents',
            sql: `
              DROP TRIGGER IF EXISTS sync_incidents_geog_trigger ON public.incidents;
              CREATE TRIGGER sync_incidents_geog_trigger
              BEFORE INSERT OR UPDATE OF latitude, longitude ON public.incidents
              FOR EACH ROW EXECUTE FUNCTION public.sync_incident_geog();
            `,
          },
          {
            description: 'Create GiST index on public.incidents(geog)',
            sql: `
              CREATE INDEX IF NOT EXISTS "incidents_geog_gist_idx"
              ON "public"."incidents" USING GIST ("geog");
            `,
          },
        ],
        postcheck: [
          {
            description: 'Verify incidents.geog column exists',
            sql: `
              SELECT 1
              FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'incidents'
                AND column_name = 'geog'
            `,
          },
          {
            description: 'Verify sync_incidents_geog_trigger exists on public.incidents',
            sql: `
              SELECT 1
              FROM pg_trigger t
              JOIN pg_class c ON c.oid = t.tgrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public'
                AND c.relname = 'incidents'
                AND t.tgname = 'sync_incidents_geog_trigger'
                AND NOT t.tgisinternal
            `,
          },
          {
            description: 'Verify incidents_geog_gist_idx exists on public.incidents',
            sql: `
              SELECT 1
              FROM pg_indexes
              WHERE schemaname = 'public'
                AND tablename = 'incidents'
                AND indexname = 'incidents_geog_gist_idx'
            `,
          },
        ],
      }),
      rawSql({
        id: 'incident_history_append_only_trigger',
        label: 'Enforce append-only trigger on incident_history reusing prevent_append_only_mutation()',
        operationClass: 'data',
        target: {
          id: 'postgres',
          details: {
            objectType: 'trigger',
            name: 'prevent_incident_history_update_delete',
          },
        },
        precheck: [],
        execute: [
          {
            description: 'Ensure prevent_append_only_mutation() trigger function exists',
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
            description: 'Attach BEFORE UPDATE OR DELETE trigger to public.incident_history',
            sql: `
              DROP TRIGGER IF EXISTS prevent_incident_history_update_delete ON public.incident_history;
              CREATE TRIGGER prevent_incident_history_update_delete
              BEFORE UPDATE OR DELETE ON public.incident_history
              FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();
            `,
          },
        ],
        postcheck: [
          {
            description: 'Verify append-only trigger exists on public.incident_history',
            sql: `
              SELECT 1
              FROM pg_trigger t
              JOIN pg_class c ON c.oid = t.tgrelid
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public'
                AND c.relname = 'incident_history'
                AND t.tgname = 'prevent_incident_history_update_delete'
                AND NOT t.tgisinternal
            `,
          },
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
