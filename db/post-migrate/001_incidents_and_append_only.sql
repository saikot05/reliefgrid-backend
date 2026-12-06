BEGIN;

-- 1. Append-only trigger function (pinned search_path)
CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % operation forbidden', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp;

-- 2. Append-only trigger on public.audit_logs
DROP TRIGGER IF EXISTS prevent_audit_logs_update_delete ON public.audit_logs;
CREATE TRIGGER prevent_audit_logs_update_delete
BEFORE UPDATE OR DELETE ON public.audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

-- 3. PostGIS geography(Point, 4326) column on public.incidents
ALTER TABLE "public"."incidents"
ADD COLUMN IF NOT EXISTS "geog" geography(Point, 4326);

-- 4. Backfill incidents.geog for existing rows
UPDATE "public"."incidents"
SET "geog" = ST_SetSRID(
  ST_MakePoint("longitude"::double precision, "latitude"::double precision),
  4326
)::geography
WHERE "geog" IS NULL
  AND "longitude" IS NOT NULL
  AND "latitude" IS NOT NULL;

-- 5. Sync trigger for incidents.geog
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

DROP TRIGGER IF EXISTS sync_incidents_geog_trigger ON public.incidents;
CREATE TRIGGER sync_incidents_geog_trigger
BEFORE INSERT OR UPDATE OF latitude, longitude ON public.incidents
FOR EACH ROW EXECUTE FUNCTION public.sync_incident_geog();

-- 6. GiST index on public.incidents(geog)
CREATE INDEX IF NOT EXISTS "incidents_geog_gist_idx"
ON "public"."incidents" USING GIST ("geog");

-- 7. Append-only trigger on public.incident_history
DROP TRIGGER IF EXISTS prevent_incident_history_update_delete ON public.incident_history;
CREATE TRIGGER prevent_incident_history_update_delete
BEFORE UPDATE OR DELETE ON public.incident_history
FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

COMMIT;
