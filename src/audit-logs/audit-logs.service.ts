import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';
import { param } from '@prisma/orm-postgres/relational-core/expression';
import type { Contract } from '../../generated/prisma/contract.js';
import { DatabaseService } from '../database/database.service.js';

export type SqlExecutor =
  | DatabaseService['client']
  | PostgresTransactionContext<Contract>;

export interface AuditLogRecord {
  id: string;
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  organization_id: string | null;
  before_state: unknown;
  after_state: unknown;
  ip_address: string | null;
  correlation_id: string | null;
  created_at: Date;
}

export interface AppendAuditLogInput {
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string;
  organizationId?: string | null;
  beforeState?: unknown;
  afterState?: unknown;
  ipAddress?: string | null;
  correlationId?: string | null;
}

const AUDIT_LOG_ROW_SPEC = {
  id: 'pg/uuid@1',
  actor_id: 'pg/uuid@1',
  action: 'pg/text@1',
  entity_type: 'pg/text@1',
  entity_id: 'pg/text@1',
  organization_id: 'pg/uuid@1',
  before_state: 'pg/jsonb@1',
  after_state: 'pg/jsonb@1',
  ip_address: 'pg/text@1',
  correlation_id: 'pg/text@1',
  created_at: 'pg/timestamptz-date@1',
} as const;

@Injectable()
export class AuditLogsService {
  constructor(private readonly databaseService: DatabaseService) {}

  /** Append an audit log entry (append-only: INSERT only, no UPDATE/DELETE). */
  async logAppend(
    input: AppendAuditLogInput,
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<void> {
    const id = randomUUID();
    const plan = executor.raw.sql`
      INSERT INTO "audit_logs" (
        id,
        actor_id,
        action,
        entity_type,
        entity_id,
        organization_id,
        before_state,
        after_state,
        ip_address,
        correlation_id
      )
      VALUES (
        ${param(id, { codecId: 'pg/uuid@1' })},
        ${param(input.actorId ?? null, { codecId: 'pg/uuid@1' })},
        ${param(input.action, { codecId: 'pg/text@1' })},
        ${param(input.entityType, { codecId: 'pg/text@1' })},
        ${param(input.entityId, { codecId: 'pg/text@1' })},
        ${param(input.organizationId ?? null, { codecId: 'pg/uuid@1' })},
        ${param(input.beforeState ?? null, { codecId: 'pg/jsonb@1' })},
        ${param(input.afterState ?? null, { codecId: 'pg/jsonb@1' })},
        ${param(input.ipAddress ?? null, { codecId: 'pg/text@1' })},
        ${param(input.correlationId ?? null, { codecId: 'pg/text@1' })}
      )
    `
      .affectedCount()
      .build();

    await executor.query(plan);
  }

  async findAll(limit = 50, offset = 0): Promise<AuditLogRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, actor_id, action, entity_type, entity_id, organization_id,
             before_state, after_state, ip_address, correlation_id, created_at
      FROM "audit_logs"
      ORDER BY created_at DESC
      LIMIT ${param(limit, { codecId: 'pg/int4@1' })}
      OFFSET ${param(offset, { codecId: 'pg/int4@1' })}
    `
      .returnsRow(AUDIT_LOG_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async findByEntity(
    entityType: string,
    entityId: string,
  ): Promise<AuditLogRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, actor_id, action, entity_type, entity_id, organization_id,
             before_state, after_state, ip_address, correlation_id, created_at
      FROM "audit_logs"
      WHERE entity_type = ${param(entityType, { codecId: 'pg/text@1' })}
        AND entity_id = ${param(entityId, { codecId: 'pg/text@1' })}
      ORDER BY created_at DESC
    `
      .returnsRow(AUDIT_LOG_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async findByActor(actorId: string): Promise<AuditLogRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, actor_id, action, entity_type, entity_id, organization_id,
             before_state, after_state, ip_address, correlation_id, created_at
      FROM "audit_logs"
      WHERE actor_id = ${param(actorId, { codecId: 'pg/uuid@1' })}
      ORDER BY created_at DESC
    `
      .returnsRow(AUDIT_LOG_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async findByOrganization(organizationId: string): Promise<AuditLogRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, actor_id, action, entity_type, entity_id, organization_id,
             before_state, after_state, ip_address, correlation_id, created_at
      FROM "audit_logs"
      WHERE organization_id = ${param(organizationId, { codecId: 'pg/uuid@1' })}
      ORDER BY created_at DESC
    `
      .returnsRow(AUDIT_LOG_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }
}
