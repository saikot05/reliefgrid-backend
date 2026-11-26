import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { param } from '@prisma/orm-postgres/relational-core/expression';
import { DatabaseService } from '../database/database.service.js';
import type { SqlExecutor } from '../audit-logs/audit-logs.service.js';

export type MembershipRole =
  | 'EMERGENCY_COORDINATOR'
  | 'RELIEF_ORGANIZATION'
  | 'SHELTER_MANAGER'
  | 'VOLUNTEER';

export type MembershipStatus = 'ACTIVE' | 'INVITED' | 'SUSPENDED';

export type CoordinatorScopeType = 'GLOBAL' | 'REGIONAL';

export interface MembershipRecord {
  id: string;
  user_id: string;
  organization_id: string;
  role: string;
  status: string;
  scope_type: string | null;
  scope_region_id: string | null;
  created_at: Date;
  updated_at: Date;
}

const MEMBERSHIP_ROW_SPEC = {
  id: 'pg/uuid@1',
  user_id: 'pg/uuid@1',
  organization_id: 'pg/uuid@1',
  role: 'pg/text@1',
  status: 'pg/text@1',
  scope_type: 'pg/text@1',
  scope_region_id: 'pg/uuid@1',
  created_at: 'pg/timestamptz-date@1',
  updated_at: 'pg/timestamptz-date@1',
} as const;

@Injectable()
export class MembershipsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async findOne(id: string): Promise<MembershipRecord | null> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, user_id, organization_id, role, status, scope_type, scope_region_id, created_at, updated_at
      FROM "memberships"
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
    `
      .returnsRow(MEMBERSHIP_ROW_SPEC)
      .build();

    const rows = await this.databaseService.client.query(plan);
    return rows[0] ?? null;
  }

  async findActiveByUserAndOrganization(
    userId: string,
    organizationId: string,
  ): Promise<MembershipRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, user_id, organization_id, role, status, scope_type, scope_region_id, created_at, updated_at
      FROM "memberships"
      WHERE user_id = ${param(userId, { codecId: 'pg/uuid@1' })}
        AND organization_id = ${param(organizationId, { codecId: 'pg/uuid@1' })}
        AND status = 'ACTIVE'
    `
      .returnsRow(MEMBERSHIP_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async findByOrganization(
    organizationId: string,
  ): Promise<MembershipRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, user_id, organization_id, role, status, scope_type, scope_region_id, created_at, updated_at
      FROM "memberships"
      WHERE organization_id = ${param(organizationId, { codecId: 'pg/uuid@1' })}
      ORDER BY created_at DESC
    `
      .returnsRow(MEMBERSHIP_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async findByUser(userId: string): Promise<MembershipRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, user_id, organization_id, role, status, scope_type, scope_region_id, created_at, updated_at
      FROM "memberships"
      WHERE user_id = ${param(userId, { codecId: 'pg/uuid@1' })}
      ORDER BY created_at DESC
    `
      .returnsRow(MEMBERSHIP_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async create(
    input: {
      userId: string;
      organizationId: string;
      role: MembershipRole;
      status?: MembershipStatus;
      scopeType?: CoordinatorScopeType | null;
      scopeRegionId?: string | null;
    },
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<MembershipRecord> {
    if (input.role === 'EMERGENCY_COORDINATOR' && !input.scopeType) {
      throw new BadRequestException(
        'EMERGENCY_COORDINATOR membership requires scopeType (GLOBAL or REGIONAL)',
      );
    }
    if (input.scopeType === 'REGIONAL' && !input.scopeRegionId) {
      throw new BadRequestException(
        'REGIONAL coordinator scope requires scopeRegionId',
      );
    }

    const id = randomUUID();
    const status = input.status ?? 'ACTIVE';
    const plan = executor.raw.sql`
      INSERT INTO "memberships" (
        id, user_id, organization_id, role, status, scope_type, scope_region_id
      )
      VALUES (
        ${param(id, { codecId: 'pg/uuid@1' })},
        ${param(input.userId, { codecId: 'pg/uuid@1' })},
        ${param(input.organizationId, { codecId: 'pg/uuid@1' })},
        ${param(input.role, { codecId: 'pg/text@1' })},
        ${param(status, { codecId: 'pg/text@1' })},
        ${param(input.scopeType ?? null, { codecId: 'pg/text@1' })},
        ${param(input.scopeRegionId ?? null, { codecId: 'pg/uuid@1' })}
      )
      RETURNING id, user_id, organization_id, role, status, scope_type, scope_region_id, created_at, updated_at
    `
      .returnsRow(MEMBERSHIP_ROW_SPEC)
      .build();

    try {
      const rows = await executor.query(plan);
      return rows[0];
    } catch (error: unknown) {
      const pgCode =
        typeof error === 'object' && error !== null && 'code' in error
          ? (error as { code?: unknown }).code
          : undefined;
      if (pgCode === '23505') {
        throw new ConflictException(
          'User already holds this membership role in the organization',
        );
      }
      if (pgCode === '23503') {
        throw new BadRequestException(
          'Referenced user, organization, or region does not exist',
        );
      }
      throw error;
    }
  }

  async update(
    id: string,
    data: {
      status?: MembershipStatus;
      scopeType?: CoordinatorScopeType | null;
      scopeRegionId?: string | null;
    },
  ): Promise<MembershipRecord | null> {
    const hasScopeType = data.scopeType !== undefined;
    const hasScopeRegionId = data.scopeRegionId !== undefined;

    const plan = this.databaseService.client.raw.sql`
      UPDATE "memberships"
      SET
        status = COALESCE(${param(data.status ?? null, { codecId: 'pg/text@1' })}, status),
        scope_type = CASE WHEN ${param(hasScopeType, { codecId: 'pg/bool@1' })} THEN ${param(data.scopeType ?? null, { codecId: 'pg/text@1' })} ELSE scope_type END,
        scope_region_id = CASE WHEN ${param(hasScopeRegionId, { codecId: 'pg/bool@1' })} THEN ${param(data.scopeRegionId ?? null, { codecId: 'pg/uuid@1' })} ELSE scope_region_id END,
        updated_at = NOW()
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
      RETURNING id, user_id, organization_id, role, status, scope_type, scope_region_id, created_at, updated_at
    `
      .returnsRow(MEMBERSHIP_ROW_SPEC)
      .build();

    const rows = await this.databaseService.client.query(plan);
    return rows[0] ?? null;
  }
}
