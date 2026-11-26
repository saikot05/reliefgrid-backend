import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { param } from '@prisma/orm-postgres/relational-core/expression';
import { DatabaseService } from '../database/database.service.js';
import type { SqlExecutor } from '../audit-logs/audit-logs.service.js';

export type GlobalRole = 'USER' | 'SYSTEM_ADMIN';

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string | null;
  global_role: string;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

export type PublicUser = Omit<UserRecord, 'password_hash'>;

const USER_ROW_SPEC = {
  id: 'pg/uuid@1',
  email: 'pg/text@1',
  password_hash: 'pg/text@1',
  full_name: 'pg/text@1',
  phone: 'pg/text@1',
  global_role: 'pg/text@1',
  is_active: 'pg/bool@1',
  created_at: 'pg/timestamptz-date@1',
  updated_at: 'pg/timestamptz-date@1',
} as const;

const PUBLIC_USER_ROW_SPEC = {
  id: 'pg/uuid@1',
  email: 'pg/text@1',
  full_name: 'pg/text@1',
  phone: 'pg/text@1',
  global_role: 'pg/text@1',
  is_active: 'pg/bool@1',
  created_at: 'pg/timestamptz-date@1',
  updated_at: 'pg/timestamptz-date@1',
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly databaseService: DatabaseService) {}

  async findOne(
    id: string,
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<PublicUser | null> {
    const plan = executor.raw.sql`
      SELECT id, email, full_name, phone, global_role, is_active, created_at, updated_at
      FROM "users"
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
    `
      .returnsRow(PUBLIC_USER_ROW_SPEC)
      .build();

    const rows = await executor.query(plan);
    return rows[0] ?? null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, email, password_hash, full_name, phone, global_role, is_active, created_at, updated_at
      FROM "users"
      WHERE email = ${param(email.trim().toLowerCase(), { codecId: 'pg/text@1' })}
    `
      .returnsRow(USER_ROW_SPEC)
      .build();

    const rows = await this.databaseService.client.query(plan);
    return rows[0] ?? null;
  }

  async create(
    input: {
      email: string;
      passwordHash: string;
      fullName: string;
      phone?: string | null;
      globalRole?: GlobalRole;
    },
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<PublicUser> {
    const id = randomUUID();
    const normalizedEmail = input.email.trim().toLowerCase();
    const globalRole = input.globalRole ?? 'USER';

    const plan = executor.raw.sql`
      INSERT INTO "users" (id, email, password_hash, full_name, phone, global_role, is_active)
      VALUES (
        ${param(id, { codecId: 'pg/uuid@1' })},
        ${param(normalizedEmail, { codecId: 'pg/text@1' })},
        ${param(input.passwordHash, { codecId: 'pg/text@1' })},
        ${param(input.fullName.trim(), { codecId: 'pg/text@1' })},
        ${param(input.phone ?? null, { codecId: 'pg/text@1' })},
        ${param(globalRole, { codecId: 'pg/text@1' })},
        true
      )
      RETURNING id, email, full_name, phone, global_role, is_active, created_at, updated_at
    `
      .returnsRow(PUBLIC_USER_ROW_SPEC)
      .build();

    const rows = await executor.query(plan);
    return rows[0];
  }

  async update(
    id: string,
    data: {
      email?: string;
      passwordHash?: string;
      fullName?: string;
      phone?: string | null;
      isActive?: boolean;
    },
  ): Promise<PublicUser | null> {
    const hasPhone = data.phone !== undefined;
    const plan = this.databaseService.client.raw.sql`
      UPDATE "users"
      SET
        email = COALESCE(${param(data.email !== undefined ? data.email.trim().toLowerCase() : null, { codecId: 'pg/text@1' })}, email),
        password_hash = COALESCE(${param(data.passwordHash ?? null, { codecId: 'pg/text@1' })}, password_hash),
        full_name = COALESCE(${param(data.fullName !== undefined ? data.fullName.trim() : null, { codecId: 'pg/text@1' })}, full_name),
        phone = CASE WHEN ${param(hasPhone, { codecId: 'pg/bool@1' })} THEN ${param(data.phone ?? null, { codecId: 'pg/text@1' })} ELSE phone END,
        is_active = COALESCE(${param(data.isActive ?? null, { codecId: 'pg/bool@1' })}, is_active),
        updated_at = NOW()
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
      RETURNING id, email, full_name, phone, global_role, is_active, created_at, updated_at
    `
      .returnsRow(PUBLIC_USER_ROW_SPEC)
      .build();

    const rows = await this.databaseService.client.query(plan);
    return rows[0] ?? null;
  }

  async remove(id: string): Promise<PublicUser | null> {
    const plan = this.databaseService.client.raw.sql`
      UPDATE "users"
      SET is_active = false, updated_at = NOW()
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
      RETURNING id, email, full_name, phone, global_role, is_active, created_at, updated_at
    `
      .returnsRow(PUBLIC_USER_ROW_SPEC)
      .build();

    const rows = await this.databaseService.client.query(plan);
    return rows[0] ?? null;
  }
}
