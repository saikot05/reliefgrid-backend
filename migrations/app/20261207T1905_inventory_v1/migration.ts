#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5add2f69f53e0c76161625b5f90e2b00812eb9f7242c9aad11addab3b284c6e9/contract';
import startContract from '../../snapshots/5add2f69f53e0c76161625b5f90e2b00812eb9f7242c9aad11addab3b284c6e9/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e952854a01c1dc1d75ca120ca34f0ada71f49b0b3b85a4a5f3f8bf2f64825711/contract';
import endContract from '../../snapshots/e952854a01c1dc1d75ca120ca34f0ada71f49b0b3b85a4a5f3f8bf2f64825711/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, rawSql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      // Create enum types first (if not existing)
      rawSql({
        id: 'create_enum_resource_category',
        label: 'Create ResourceCategory enum',
        operationClass: ' additive',
        sql: 'CREATE TYPE IF NOT EXISTS "public"."resource_category" AS ENUM (\'FOOD\', \'WATER\', \'MEDICAL\', \'EMERGENCY_KIT\', \'BLANKET\', \'RESCUE_EQUIPMENT\', \'TRANSPORT\')'
      }),
      rawSql({
        id: 'create_enum_stock_movement_type',
        label: 'Create StockMovementType enum',
        operationClass: ' additive',
        sql: 'CREATE TYPE IF NOT EXISTS "public"."stock_movement_type" AS ENUM (\'INITIAL\', \'ADD\', \'REMOVE\')'
      }),

      // Create resource_types table
      rawSql({
        id: 'create_resource_types_table',
        label: 'Create resource_types table',
        sql: `
          CREATE TABLE IF NOT EXISTS "public"."resource_types" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "name" text NOT NULL,
            "category" "public"."resource_category" NOT NULL,
            "unit" text NOT NULL,
            "description" text,
            "is_active" boolean NOT NULL DEFAULT true,
            "created_at" timestamp with time zone NOT NULL DEFAULT now(),
            "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
            CONSTRAINT "resource_types_pkey" PRIMARY KEY ("id"),
            CONSTRAINT "resource_types_name_key" UNIQUE ("name")
          );
          CREATE INDEX IF NOT EXISTS "resource_types_category_active_idx" ON "public"."resource_types" ("category", "is_active");
          COMMENT ON TABLE "public"."resource_types" IS 'Catalog of resource types for inventory management';
        `
      }),

      // Create inventory_items table
      rawSql({
        id: 'create_inventory_items_table',
        label: 'Create inventory_items table',
        sql: `
          CREATE TABLE IF NOT EXISTS "public"."inventory_items" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "organization_id" uuid NOT NULL,
            "resource_type_id" uuid NOT NULL,
            "storage_location" text NOT NULL,
            "quantity_on_hand" integer NOT NULL DEFAULT 0,
            "shareable_quantity" integer NOT NULL DEFAULT 0,
            "reserved_quantity" integer NOT NULL DEFAULT 0,
            "is_active" boolean NOT NULL DEFAULT true,
            "created_at" timestamp with time zone NOT NULL DEFAULT now(),
            "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
            CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id"),
            CONSTRAINT "uq_inventory_org_type_location" UNIQUE ("organization_id", "resource_type_id", "storage_location"),
            CONSTRAINT "inventory_qty_on_hand_nonneg" CHECK (quantity_on_hand >= 0),
            CONSTRAINT "inventory_shareable_range" CHECK (shareable_quantity >= 0 AND shareable_quantity <= quantity_on_hand),
            CONSTRAINT "inventory_reserved_range" CHECK (reserved_quantity >= 0 AND reserved_quantity <= quantity_on_hand)
          );
          CREATE INDEX IF NOT EXISTS "inventory_org_active_idx" ON "public"."inventory_items" ("organization_id", "is_active");
          CREATE INDEX IF NOT EXISTS "inventory_resource_type_idx" ON "public"."inventory_items" ("resource_type_id");
          COMMENT ON TABLE "public"."inventory_items" IS 'Organization inventory items with stock levels';
        `
      }),

      // Create stock_movements table
      rawSql({
        id: 'create_stock_movements_table',
        label: 'Create stock_movements table',
        sql: `
          CREATE TABLE IF NOT EXISTS "public"."stock_movements" (
            "id" uuid NOT NULL DEFAULT gen_random_uuid(),
            "inventory_item_id" uuid NOT NULL,
            "organization_id" uuid NOT NULL,
            "movement_type" "public"."stock_movement_type" NOT NULL,
            "delta" integer NOT NULL,
            "quantity_before" integer NOT NULL,
            "quantity_after" integer NOT NULL,
            "reason" text,
            "actor_id" uuid,
            "created_at" timestamp with time zone NOT NULL DEFAULT now(),
            CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id"),
            CONSTRAINT "stock_movements_delta_nonzero" CHECK (delta <> 0),
            CONSTRAINT "stock_movements_qty_after_calc" CHECK (quantity_after = quantity_before + delta AND quantity_after >= 0)
          );
          CREATE INDEX IF NOT EXISTS "stock_movements_inv_item_time_idx" ON "public"."stock_movements" ("inventory_item_id", "created_at");
          CREATE INDEX IF NOT EXISTS "stock_movements_org_time_idx" ON "public"."stock_movements" ("organization_id", "created_at");
          COMMENT ON TABLE "public"."stock_movements" IS 'Append-only log of all stock changes';
        `
      }),

      // Add foreign keys after tables exist
      rawSql({
        id: 'add_fk_inventory_org',
        label: 'Add org fk on inventory_items',
        sql: `
          ALTER TABLE "public"."inventory_items"
            ADD CONSTRAINT "inventory_items_organization_id_fkey"
            FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON DELETE RESTRICT;
        `
      }),
      rawSql({
        id: 'add_fk_inventory_type',
        label: 'Add type fk on inventory_items',
        sql: `
          ALTER TABLE "public"."inventory_items"
            ADD CONSTRAINT "inventory_items_resource_type_id_fkey"
            FOREIGN KEY ("resource_type_id") REFERENCES "public"."resource_types" ("id") ON DELETE RESTRICT;
        `
      }),
      rawSql({
        id: 'add_fk_inventory_item_movement',
        label: 'Add item fk on stock_movements',
        sql: `
          ALTER TABLE "public"."stock_movements"
            ADD CONSTRAINT "stock_movements_inventory_item_id_fkey"
            FOREIGN KEY ("inventory_item_id") REFERENCES "public"."inventory_items" ("id") ON DELETE RESTRICT;
        `
      }),
      rawSql({
        id: 'add_fk_stock_movements_org',
        label: 'Add org fk on stock_movements',
        sql: `
          ALTER TABLE "public"."stock_movements"
            ADD CONSTRAINT "stock_movements_organization_id_fkey"
            FOREIGN KEY ("organization_id") REFERENCES "public"."organizations" ("id") ON DELETE RESTRICT;
        `
      }),
      rawSql({
        id: 'add_fk_stock_movements_actor',
        label: 'Add actor fk on stock_movements',
        sql: `
          ALTER TABLE "public"."stock_movements"
            ADD CONSTRAINT "stock_movements_actor_id_fkey"
            FOREIGN KEY ("actor_id") REFERENCES "public"."users" ("id") ON DELETE SET NULL;
        `
      }),

      // Create append-only trigger for stock_movements (block UPDATE and DELETE)
      rawSql({
        id: 'create_stock_movements_append_only_trigger',
        label: 'Create append-only trigger on stock_movements',
        sql: `
          -- Drop trigger if exists (idempotent)
          DROP TRIGGER IF EXISTS prevent_stock_movements_update_delete ON "public"."stock_movements";

          -- Create trigger function
          CREATE OR REPLACE FUNCTION public.prevent_stock_movements_update_delete()
          RETURNS trigger AS \$\$
          BEGIN
            RAISE EXCEPTION 'Table % is append-only; % operation forbidden', TG_TABLE_NAME, TG_OP;
          END;
          \$\$ LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp;

          -- Create append-only trigger
          CREATE TRIGGER prevent_stock_movements_update_delete
          BEFORE UPDATE OR DELETE ON "public"."stock_movements"
          FOR EACH ROW EXECUTE FUNCTION public.prevent_stock_movements_update_delete();
        `
      })
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
