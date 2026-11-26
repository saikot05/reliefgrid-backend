import { createHash, randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { param } from '@prisma/orm-postgres/relational-core/expression';
import type { SqlExecutor } from '../audit-logs/audit-logs.service.js';
import { DatabaseService } from '../database/database.service.js';

export interface IdempotencyRecord {
  id: string;
  actor_key: string;
  key: string;
  endpoint: string;
  request_hash: string;
  response_status: number;
  response_body: unknown;
  expires_at: Date;
  created_at: Date;
}

export interface IdempotentExecutionResult<T = unknown> {
  replayed: boolean;
  status: number;
  body: T;
}

const IDEMPOTENCY_ROW_SPEC = {
  id: 'pg/uuid@1',
  actor_key: 'pg/text@1',
  key: 'pg/text@1',
  endpoint: 'pg/text@1',
  request_hash: 'pg/text@1',
  response_status: 'pg/int4@1',
  response_body: 'pg/jsonb@1',
  expires_at: 'pg/timestamptz-date@1',
  created_at: 'pg/timestamptz-date@1',
} as const;

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([a], [b]) => a.localeCompare(b),
    );
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      if (v !== undefined) {
        out[k] = canonicalize(v);
      }
    }
    return out;
  }
  return value;
}

export function hashIdempotentRequest(payload: unknown): string {
  const serialized = JSON.stringify(canonicalize(payload ?? null));
  return createHash('sha256').update(serialized).digest('hex');
}

@Injectable()
export class IdempotencyService {
  private static readonly TTL_HOURS = 24;

  constructor(private readonly databaseService: DatabaseService) {}

  async executeIdempotent<T>(
    input: {
      actorKey: string;
      key: string;
      endpoint: string;
      requestPayload: unknown;
    },
    handler: (tx: SqlExecutor) => Promise<{ status: number; body: T }>,
  ): Promise<IdempotentExecutionResult<T>> {
    const requestHash = hashIdempotentRequest(input.requestPayload);
    const lockInput = `${input.actorKey}:${input.key}`;

    return this.databaseService.transaction(async (tx) => {
      // §6.6 Concurrency serialization via transaction-scoped advisory lock
      const lockPlan = tx.raw.sql`
        SELECT pg_advisory_xact_lock(hashtext(${param(lockInput, { codecId: 'pg/text@1' })})) AS locked
      `
        .returnsRow({ locked: 'pg/text@1' })
        .build();
      await tx.query(lockPlan);

      const lookupPlan = tx.raw.sql`
        SELECT id, actor_key, key, endpoint, request_hash, response_status, response_body, expires_at, created_at
        FROM "idempotency_keys"
        WHERE actor_key = ${param(input.actorKey, { codecId: 'pg/text@1' })}
          AND key = ${param(input.key, { codecId: 'pg/text@1' })}
      `
        .returnsRow(IDEMPOTENCY_ROW_SPEC)
        .build();

      const existingRows = await tx.query(lookupPlan);
      const existing = existingRows[0];

      if (existing) {
        if (existing.expires_at.getTime() > Date.now()) {
          if (
            existing.request_hash !== requestHash ||
            existing.endpoint !== input.endpoint
          ) {
            throw new ConflictException(
              'Idempotency-Key reused with a different request payload or endpoint',
            );
          }

          return {
            replayed: true,
            status: existing.response_status,
            body: existing.response_body as T,
          };
        }

        // Expired key: delete before re-inserting
        const deleteExpiredPlan = tx.raw.sql`
          DELETE FROM "idempotency_keys"
          WHERE id = ${param(existing.id, { codecId: 'pg/uuid@1' })}
        `
          .affectedCount()
          .build();
        await tx.query(deleteExpiredPlan);
      }

      const result = await handler(tx);
      const expiresAt = new Date(
        Date.now() + IdempotencyService.TTL_HOURS * 60 * 60 * 1000,
      );
      const id = randomUUID();

      const insertPlan = tx.raw.sql`
        INSERT INTO "idempotency_keys" (
          id, actor_key, key, endpoint, request_hash, response_status, response_body, expires_at
        )
        VALUES (
          ${param(id, { codecId: 'pg/uuid@1' })},
          ${param(input.actorKey, { codecId: 'pg/text@1' })},
          ${param(input.key, { codecId: 'pg/text@1' })},
          ${param(input.endpoint, { codecId: 'pg/text@1' })},
          ${param(requestHash, { codecId: 'pg/text@1' })},
          ${param(result.status, { codecId: 'pg/int4@1' })},
          ${param(result.body ?? null, { codecId: 'pg/jsonb@1' })},
          ${param(expiresAt, { codecId: 'pg/timestamptz-date@1' })}
        )
      `
        .affectedCount()
        .build();
      await tx.query(insertPlan);

      return {
        replayed: false,
        status: result.status,
        body: result.body,
      };
    });
  }

  async purgeExpired(): Promise<void> {
    const plan = this.databaseService.client.raw.sql`
      DELETE FROM "idempotency_keys"
      WHERE expires_at < NOW()
    `
      .affectedCount()
      .build();

    await this.databaseService.client.query(plan);
  }
}
