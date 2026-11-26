import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { param } from '@prisma/orm-postgres/relational-core/expression';
import { DatabaseService } from '../database/database.service.js';
import type { SqlExecutor } from '../audit-logs/audit-logs.service.js';

export interface RefreshTokenSessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  user_agent: string | null;
  ip_address: string | null;
  created_at: Date;
}

const SESSION_ROW_SPEC = {
  id: 'pg/uuid@1',
  user_id: 'pg/uuid@1',
  token_hash: 'pg/text@1',
  family_id: 'pg/uuid@1',
  expires_at: 'pg/timestamptz-date@1',
  revoked_at: 'pg/timestamptz-date@1',
  user_agent: 'pg/text@1',
  ip_address: 'pg/text@1',
  created_at: 'pg/timestamptz-date@1',
} as const;

@Injectable()
export class RefreshTokenSessionsService {
  constructor(private readonly databaseService: DatabaseService) {}

  async findByTokenHash(
    tokenHash: string,
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<RefreshTokenSessionRecord | null> {
    const plan = executor.raw.sql`
      SELECT id, user_id, token_hash, family_id, expires_at, revoked_at, user_agent, ip_address, created_at
      FROM "refresh_token_sessions"
      WHERE token_hash = ${param(tokenHash, { codecId: 'pg/text@1' })}
    `
      .returnsRow(SESSION_ROW_SPEC)
      .build();

    const rows = await executor.query(plan);
    return rows[0] ?? null;
  }

  async findActiveByUser(userId: string): Promise<RefreshTokenSessionRecord[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, user_id, token_hash, family_id, expires_at, revoked_at, user_agent, ip_address, created_at
      FROM "refresh_token_sessions"
      WHERE user_id = ${param(userId, { codecId: 'pg/uuid@1' })}
        AND revoked_at IS NULL
        AND expires_at > NOW()
      ORDER BY created_at DESC
    `
      .returnsRow(SESSION_ROW_SPEC)
      .build();

    return [...(await this.databaseService.client.query(plan))];
  }

  async createSession(
    input: {
      userId: string;
      tokenHash: string;
      familyId: string;
      expiresAt: Date;
      userAgent?: string | null;
      ipAddress?: string | null;
    },
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<RefreshTokenSessionRecord> {
    const id = randomUUID();
    const plan = executor.raw.sql`
      INSERT INTO "refresh_token_sessions" (
        id, user_id, token_hash, family_id, expires_at, user_agent, ip_address
      )
      VALUES (
        ${param(id, { codecId: 'pg/uuid@1' })},
        ${param(input.userId, { codecId: 'pg/uuid@1' })},
        ${param(input.tokenHash, { codecId: 'pg/text@1' })},
        ${param(input.familyId, { codecId: 'pg/uuid@1' })},
        ${param(input.expiresAt, { codecId: 'pg/timestamptz-date@1' })},
        ${param(input.userAgent ?? null, { codecId: 'pg/text@1' })},
        ${param(input.ipAddress ?? null, { codecId: 'pg/text@1' })}
      )
      RETURNING id, user_id, token_hash, family_id, expires_at, revoked_at, user_agent, ip_address, created_at
    `
      .returnsRow(SESSION_ROW_SPEC)
      .build();

    const rows = await executor.query(plan);
    return rows[0];
  }

  async revokeById(
    id: string,
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<void> {
    const plan = executor.raw.sql`
      UPDATE "refresh_token_sessions"
      SET revoked_at = NOW()
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
        AND revoked_at IS NULL
    `
      .affectedCount()
      .build();

    await executor.query(plan);
  }

  async revokeFamily(
    familyId: string,
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<void> {
    const plan = executor.raw.sql`
      UPDATE "refresh_token_sessions"
      SET revoked_at = NOW()
      WHERE family_id = ${param(familyId, { codecId: 'pg/uuid@1' })}
        AND revoked_at IS NULL
    `
      .affectedCount()
      .build();

    await executor.query(plan);
  }

  async revokeAllByUser(
    userId: string,
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<void> {
    const plan = executor.raw.sql`
      UPDATE "refresh_token_sessions"
      SET revoked_at = NOW()
      WHERE user_id = ${param(userId, { codecId: 'pg/uuid@1' })}
        AND revoked_at IS NULL
    `
      .affectedCount()
      .build();

    await executor.query(plan);
  }
}
