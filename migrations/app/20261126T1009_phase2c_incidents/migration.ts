#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5add2f69f53e0c76161625b5f90e2b00812eb9f7242c9aad11addab3b284c6e9/contract';
import endContract from '../../snapshots/5add2f69f53e0c76161625b5f90e2b00812eb9f7242c9aad11addab3b284c6e9/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527/contract';
import startContract from '../../snapshots/a0d5942e37da442750225244edc7b0e21582e02e2a55fcb9c07ccf68adf17527/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'incident_history',
        columns: [
          col('actor_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('from_status', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('incident_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('note', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('to_status', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'incident_history_from_status_check_616a0b7d',
            sql`"from_status" IN ('REPORTED', 'VERIFIED', 'ACTIVE', 'RESOLVED', 'CLOSED')`,
          ),
          checkExpression(
            'incident_history_to_status_check_5c7c2008',
            sql`"to_status" IN ('REPORTED', 'VERIFIED', 'ACTIVE', 'RESOLVED', 'CLOSED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'incidents',
        columns: [
          col('affected_population', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('category', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('created_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('created_by_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('deleted_at', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('description', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('latitude', 'numeric(9,6)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 9, scale: 6 } },
          }),
          col('location_name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('longitude', 'numeric(9,6)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 9, scale: 6 } },
          }),
          col('organization_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('region_id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('reported_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('severity', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('REPORTED'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updated_at', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression('incidents_affected_nonneg_ff7f054f', sql`affected_population >= 0`),
          checkExpression(
            'incidents_category_check_2a08efaf',
            sql`"category" IN ('FLOOD', 'CYCLONE', 'EARTHQUAKE', 'FIRE', 'LANDSLIDE', 'INFRASTRUCTURE_FAILURE')`,
          ),
          checkExpression('incidents_lat_range_8b155053', sql`latitude >= -90 AND latitude <= 90`),
          checkExpression(
            'incidents_lng_range_5730172f',
            sql`longitude >= -180 AND longitude <= 180`,
          ),
          checkExpression(
            'incidents_severity_check_f5402c81',
            sql`"severity" IN ('LOW', 'MODERATE', 'HIGH', 'SEVERE')`,
          ),
          checkExpression(
            'incidents_status_check_77492553',
            sql`"status" IN ('REPORTED', 'VERIFIED', 'ACTIVE', 'RESOLVED', 'CLOSED')`,
          ),
        ],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_history',
        index: 'incident_history_actor_id_idx_69a2164d',
        columns: ['actor_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_history',
        index: 'incident_history_inc_time_idx_347a23b1',
        columns: ['incident_id', 'created_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incident_history',
        index: 'incident_history_incident_id_idx_4eb9ca99',
        columns: ['incident_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_category_deleted_idx_5dff2eae',
        columns: ['category', 'deleted_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_created_by_id_idx_2b1d9a03',
        columns: ['created_by_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_org_status_deleted_idx_91f3fa6e',
        columns: ['organization_id', 'status', 'deleted_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_organization_id_idx_1a5cd3f5',
        columns: ['organization_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_region_id_idx_22635963',
        columns: ['region_id'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_region_status_deleted_idx_d758b48c',
        columns: ['region_id', 'status', 'deleted_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_reported_at_idx_54ef9475',
        columns: ['reported_at'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'incidents',
        index: 'incidents_severity_deleted_idx_aef752ee',
        columns: ['severity', 'deleted_at'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'incident_history',
        foreignKey: {
          name: 'incident_history_incident_id_fkey',
          columns: ['incident_id'],
          references: { schema: 'public', table: 'incidents', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'incident_history',
        foreignKey: {
          name: 'incident_history_actor_id_fkey',
          columns: ['actor_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'incidents',
        foreignKey: {
          name: 'incidents_region_id_fkey',
          columns: ['region_id'],
          references: { schema: 'public', table: 'regions', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'incidents',
        foreignKey: {
          name: 'incidents_created_by_id_fkey',
          columns: ['created_by_id'],
          references: { schema: 'public', table: 'users', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'incidents',
        foreignKey: {
          name: 'incidents_organization_id_fkey',
          columns: ['organization_id'],
          references: { schema: 'public', table: 'organizations', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
