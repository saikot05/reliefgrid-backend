import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { param } from '@prisma/orm-postgres/relational-core/expression';
import { DatabaseService } from '../database/database.service.js';
import type { SqlExecutor } from '../audit-logs/audit-logs.service.js';

export type OrganizationType =
  | 'GOVERNMENT'
  | 'NGO'
  | 'UN_AGENCY'
  | 'COMMUNITY';

export interface OrganizationRecord {
  id: string;
  name: string;
  slug: string;
  type: string;
  region_id: string | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

const ORGANIZATION_ROW_SPEC = {
  id: 'pg/uuid@1',
  name: 'pg/text@1',
  slug: 'pg/text@1',
  type: 'pg/text@1',
  region_id: 'pg/uuid@1',
  is_active: 'pg/bool@1',
  created_at: 'pg/timestamptz-date@1',
  updated_at: 'pg/timestamptz-date@1',
} as const;

@Injectable()
export class OrganizationsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async findAll(): Promise<OrganizationRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, name, slug, type, region_id, is_active, created_at, updated_at
      FROM "organizations"
      ORDER BY created_at DESC
    `
      .returnsRow(ORGANIZATION_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async findOne(id: string): Promise<OrganizationRecord | null> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, name, slug, type, region_id, is_active, created_at, updated_at
      FROM "organizations"
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
    `
      .returnsRow(ORGANIZATION_ROW_SPEC)
      .build();

    const rows = await this.databaseService.client.query(plan);
    return rows[0] ?? null;
  }

  async findBySlug(slug: string): Promise<OrganizationRecord | null> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, name, slug, type, region_id, is_active, created_at, updated_at
      FROM "organizations"
      WHERE slug = ${param(slug.trim().toLowerCase(), { codecId: 'pg/text@1' })}
    `
      .returnsRow(ORGANIZATION_ROW_SPEC)
      .build();

    const rows = await this.databaseService.client.query(plan);
    return rows[0] ?? null;
  }

  async findByRegion(regionId: string): Promise<OrganizationRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, name, slug, type, region_id, is_active, created_at, updated_at
      FROM "organizations"
      WHERE region_id = ${param(regionId, { codecId: 'pg/uuid@1' })}
      ORDER BY name ASC
    `
      .returnsRow(ORGANIZATION_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async create(
    input: {
      name: string;
      slug: string;
      type: OrganizationType;
      regionId?: string | null;
    },
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<OrganizationRecord> {
    const id = randomUUID();
    const plan = executor.raw.sql`
      INSERT INTO "organizations" (id, name, slug, type, region_id, is_active)
      VALUES (
        ${param(id, { codecId: 'pg/uuid@1' })},
        ${param(input.name.trim(), { codecId: 'pg/text@1' })},
        ${param(input.slug.trim().toLowerCase(), { codecId: 'pg/text@1' })},
        ${param(input.type, { codecId: 'pg/text@1' })},
        ${param(input.regionId ?? null, { codecId: 'pg/uuid@1' })},
        true
      )
      RETURNING id, name, slug, type, region_id, is_active, created_at, updated_at
    `
      .returnsRow(ORGANIZATION_ROW_SPEC)
      .build();

    const rows = await executor.query(plan);
    return rows[0];
  }

  async update(
    id: string,
    data: {
      name?: string;
      slug?: string;
      type?: OrganizationType;
      regionId?: string | null;
      isActive?: boolean;
    },
  ): Promise<OrganizationRecord | null> {
    const hasRegionId = data.regionId !== undefined;
    const plan = this.databaseService.client.raw.sql`
      UPDATE "organizations"
      SET
        name = COALESCE(${param(data.name !== undefined ? data.name.trim() : null, { codecId: 'pg/text@1' })}, name),
        slug = COALESCE(${param(data.slug !== undefined ? data.slug.trim().toLowerCase() : null, { codecId: 'pg/text@1' })}, slug),
        type = COALESCE(${param(data.type ?? null, { codecId: 'pg/text@1' })}, type),
        region_id = CASE WHEN ${param(hasRegionId, { codecId: 'pg/bool@1' })} THEN ${param(data.regionId ?? null, { codecId: 'pg/uuid@1' })} ELSE region_id END,
        is_active = COALESCE(${param(data.isActive ?? null, { codecId: 'pg/bool@1' })}, is_active),
        updated_at = NOW()
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
      RETURNING id, name, slug, type, region_id, is_active, created_at, updated_at
    `
      .returnsRow(ORGANIZATION_ROW_SPEC)
      .build();

    const rows = await this.databaseService.client.query(plan);
    return rows[0] ?? null;
  }
}
