import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import type { Server } from 'http';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { DatabaseService } from '../src/database/database.service.js';
import { IdempotencyService } from '../src/idempotency/idempotency.service.js';

describe('Phase 2B Auth, RBAC, Idempotency & Audit Logs (e2e)', () => {
  let app: INestApplication<Server>;
  let db: DatabaseService;
  let idempotencyService: IdempotencyService;

  const runTag = randomUUID().slice(0, 8);
  const password = 'StrongPassword123!';
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdIdempotencyKeys: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    db = moduleFixture.get<DatabaseService>(DatabaseService);
    idempotencyService =
      moduleFixture.get<IdempotencyService>(IdempotencyService);
  }, 30000);

  afterAll(async () => {
    if (db) {
      for (const key of createdIdempotencyKeys) {
        await db.client.execute(
          db.raw.sql`DELETE FROM "idempotency_keys" WHERE key = ${key}`
            .affectedCount()
            .build(),
        );
      }
      for (const userId of createdUserIds) {
        await db.client.execute(
          db.raw.sql`DELETE FROM "refresh_token_sessions" WHERE user_id = ${userId}::uuid`
            .affectedCount()
            .build(),
        );
        await db.client.execute(
          db.raw.sql`DELETE FROM "memberships" WHERE user_id = ${userId}::uuid`
            .affectedCount()
            .build(),
        );
        await db.client.execute(
          db.raw.sql`UPDATE "users" SET is_active = false WHERE id = ${userId}::uuid`
            .affectedCount()
            .build(),
        );
      }
      for (const orgId of createdOrgIds) {
        await db.client.execute(
          db.raw.sql`UPDATE "organizations" SET is_active = false WHERE id = ${orgId}::uuid`
            .affectedCount()
            .build(),
        );
      }
    }
    if (app) {
      await app.close();
    }
  });

  async function createOrg(name: string): Promise<string> {
    const id = randomUUID();
    const slug = `e2e-org-${runTag}-${id.slice(0, 6)}`;
    await db.client.execute(
      db.raw.sql`
        INSERT INTO "organizations" (id, name, slug, type, is_active)
        VALUES (${id}::uuid, ${name}, ${slug}, 'NGO', true)
      `
        .affectedCount()
        .build(),
    );
    createdOrgIds.push(id);
    return id;
  }

  async function createTestUser(emailPrefix: string): Promise<{
    id: string;
    email: string;
  }> {
    const id = randomUUID();
    const email = `${emailPrefix}-${runTag}-${id.slice(0, 6)}@reliefgrid.test`;
    const hash = await bcrypt.hash(password, 10);
    await db.client.execute(
      db.raw.sql`
        INSERT INTO "users" (id, email, password_hash, full_name, global_role, is_active)
        VALUES (${id}::uuid, ${email}, ${hash}, 'E2E Test User', 'USER', true)
      `
        .affectedCount()
        .build(),
    );
    createdUserIds.push(id);
    return { id, email };
  }

  it('registers a VOLUNTEER (USER) and rejects user-supplied role fields', async () => {
    const email = `reg-${runTag}@reliefgrid.test`;

    // Attempt to self-register with a privileged role field -> rejected by ValidationPipe
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `priv-${runTag}@reliefgrid.test`,
        password,
        fullName: 'Privilege Escalation Attempt',
        globalRole: 'SYSTEM_ADMIN',
      })
      .expect(400);

    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email: `priv2-${runTag}@reliefgrid.test`,
        password,
        fullName: 'Role Escalation Attempt',
        role: 'EMERGENCY_COORDINATOR',
      })
      .expect(400);

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password,
        fullName: 'Volunteer E2E',
      })
      .expect(201);

    const userId = res.body.user.id as string;
    createdUserIds.push(userId);
    expect(res.body.user.global_role).toBe('USER');
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toEqual(expect.any(String));
  });

  it('handles login, invalid credentials, missing/invalid token, and logout', async () => {
    const user = await createTestUser('auth');

    // Failed login
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'WrongPassword123!' })
      .expect(401);

    // Missing token
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);

    // Invalid token
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token')
      .expect(401);

    // Successful login
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);

    const { accessToken, refreshToken } = loginRes.body as {
      accessToken: string;
      refreshToken: string;
    };

    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(200);

    // Logout
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ refreshToken })
      .expect(200);

    // Refresh after logout fails
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken })
      .expect(401);
  });

  it('rotates refresh tokens and revokes entire family on reuse', async () => {
    const user = await createTestUser('refresh');

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);

    const firstRefresh = loginRes.body.refreshToken as string;

    const rotateRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: firstRefresh })
      .expect(200);

    const secondRefresh = rotateRes.body.refreshToken as string;
    expect(secondRefresh).not.toBe(firstRefresh);

    // Reuse old refresh token -> 401 & revokes family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: firstRefresh })
      .expect(401);

    // Newly rotated token in the same family is now also revoked -> 401
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: secondRefresh })
      .expect(401);
  });

  it('denies suspended membership, wrong role, and cross-organization IDOR access', async () => {
    const orgA = await createOrg('Org A');
    const orgB = await createOrg('Org B');
    const user = await createTestUser('rbac');

    // Active VOLUNTEER in Org A, SUSPENDED EMERGENCY_COORDINATOR in Org B
    await db.client.execute(
      db.raw.sql`
        INSERT INTO "memberships" (id, user_id, organization_id, role, status)
        VALUES (${randomUUID()}::uuid, ${user.id}::uuid, ${orgA}::uuid, 'VOLUNTEER', 'ACTIVE')
      `
        .affectedCount()
        .build(),
    );
    await db.client.execute(
      db.raw.sql`
        INSERT INTO "memberships" (id, user_id, organization_id, role, status, scope_type)
        VALUES (${randomUUID()}::uuid, ${user.id}::uuid, ${orgB}::uuid, 'EMERGENCY_COORDINATOR', 'SUSPENDED', 'GLOBAL')
      `
        .affectedCount()
        .build(),
    );

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);
    const token = loginRes.body.accessToken as string;

    // Wrong global role (USER accessing SYSTEM_ADMIN route) -> 403
    await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);

    // Suspended membership on @OrgRoles('EMERGENCY_COORDINATOR') -> 403
    await request(app.getHttpServer())
      .get('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgB)
      .expect(403);

    // Cross-organization IDOR: member of Org A querying Org B's audit logs -> 403
    await request(app.getHttpServer())
      .get(`/api/v1/audit-logs/organization/${orgB}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('enforces idempotency replay, 409 conflict on payload mismatch, and concurrent single execution', async () => {
    const actorKey = `e2e:${runTag}`;
    const key1 = `key-replay-${runTag}`;
    const key2 = `key-concurrent-${runTag}`;
    createdIdempotencyKeys.push(key1, key2);

    let executions = 0;
    const first = await idempotencyService.executeIdempotent(
      {
        actorKey,
        key: key1,
        endpoint: 'POST:/api/v1/test',
        requestPayload: { amount: 10 },
      },
      async () => {
        executions += 1;
        return { status: 201, body: { ok: true, count: executions } };
      },
    );
    expect(first).toEqual({
      replayed: false,
      status: 201,
      body: { ok: true, count: 1 },
    });

    const replay = await idempotencyService.executeIdempotent(
      {
        actorKey,
        key: key1,
        endpoint: 'POST:/api/v1/test',
        requestPayload: { amount: 10 },
      },
      async () => {
        executions += 1;
        return { status: 201, body: { ok: true, count: executions } };
      },
    );
    expect(replay).toEqual({
      replayed: true,
      status: 201,
      body: { ok: true, count: 1 },
    });
    expect(executions).toBe(1);

    await expect(
      idempotencyService.executeIdempotent(
        {
          actorKey,
          key: key1,
          endpoint: 'POST:/api/v1/test',
          requestPayload: { amount: 99 },
        },
        async () => ({ status: 201, body: { ok: true } }),
      ),
    ).rejects.toThrow(ConflictException);

    let concurrentExecutions = 0;
    const [r1, r2] = await Promise.all([
      idempotencyService.executeIdempotent(
        {
          actorKey,
          key: key2,
          endpoint: 'POST:/api/v1/concurrent',
          requestPayload: { item: 'water' },
        },
        async () => {
          concurrentExecutions += 1;
          await new Promise((r) => setTimeout(r, 50));
          return { status: 201, body: { seq: concurrentExecutions } };
        },
      ),
      idempotencyService.executeIdempotent(
        {
          actorKey,
          key: key2,
          endpoint: 'POST:/api/v1/concurrent',
          requestPayload: { item: 'water' },
        },
        async () => {
          concurrentExecutions += 1;
          await new Promise((r) => setTimeout(r, 50));
          return { status: 201, body: { seq: concurrentExecutions } };
        },
      ),
    ]);

    expect(concurrentExecutions).toBe(1);
    expect(r1.body).toEqual({ seq: 1 });
    expect(r2.body).toEqual({ seq: 1 });
    expect([r1.replayed, r2.replayed].sort()).toEqual([false, true]);
  });

  it('writes audit logs without secrets and rejects UPDATE/DELETE on audit_logs', async () => {
    const user = await createTestUser('audit');
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);

    const rows = await db.client.query(
      db.raw.sql`
        SELECT id, action, before_state, after_state
        FROM "audit_logs"
        WHERE actor_id = ${user.id}::uuid
        ORDER BY created_at DESC
        LIMIT 5
      `
        .returnsRow({
          id: 'pg/uuid@1',
          action: 'pg/text@1',
          before_state: 'pg/jsonb@1',
          after_state: 'pg/jsonb@1',
        })
        .build(),
    );

    expect(rows.length).toBeGreaterThanOrEqual(1);
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain(password);
    expect(serialized).not.toContain('password_hash');
    expect(serialized).not.toContain('refreshToken');
    expect(serialized).not.toContain('accessToken');

    const auditId = rows[0]!.id;

    await expect(
      db.client.execute(
        db.raw.sql`UPDATE "audit_logs" SET action = 'TAMPERED' WHERE id = ${auditId}::uuid`
          .affectedCount()
          .build(),
      ),
    ).rejects.toThrow(/append-only/i);

    await expect(
      db.client.execute(
        db.raw.sql`DELETE FROM "audit_logs" WHERE id = ${auditId}::uuid`
          .affectedCount()
          .build(),
      ),
    ).rejects.toThrow(/append-only/i);
  });

  it('refreshes via httpOnly cookie and revokes family on cookie reuse', async () => {
    const user = await createTestUser('cookie-refresh');
    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: user.email, password })
      .expect(200);

    const setCookieHeader = loginRes.headers['set-cookie'];
    const cookies = Array.isArray(setCookieHeader)
      ? setCookieHeader
      : setCookieHeader
        ? [setCookieHeader]
        : [];
    const rgCookie = cookies.find((c) => c.startsWith('rg_refresh='));
    expect(rgCookie).toBeDefined();
    expect(rgCookie).toContain('HttpOnly');
    expect(rgCookie).toContain('Path=/api/v1/auth');

    const cookiePair = rgCookie!.split(';')[0]!;

    // Refresh using cookie only (empty body)
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookiePair)
      .send({})
      .expect(200);

    expect(refreshRes.body.accessToken).toBeDefined();
    const newCookies = Array.isArray(refreshRes.headers['set-cookie'])
      ? refreshRes.headers['set-cookie']
      : refreshRes.headers['set-cookie']
        ? [refreshRes.headers['set-cookie']]
        : [];
    const newRgCookie = newCookies.find((c) => c.startsWith('rg_refresh='));
    expect(newRgCookie).toBeDefined();
    const newCookiePair = newRgCookie!.split(';')[0]!;

    // Reusing the old cookie must return generic 401 and revoke the entire family
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookiePair)
      .send({})
      .expect(401);
    expect(reuseRes.body.message).toBe('Invalid refresh token');

    // The newly rotated cookie must now also be revoked
    const revokedRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', newCookiePair)
      .send({})
      .expect(401);
    expect(revokedRes.body.message).toBe('Invalid refresh token');
  });

  it('returns 429 on 6th rapid login attempt', async () => {
    const email = `ratelimit-${runTag}@reliefgrid.test`;
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'WrongPassword123!' })
        .expect(401);
    }

    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'WrongPassword123!' })
      .expect(429);
  });

  it('returns identical response body for wrong email and wrong password', async () => {
    const user = await createTestUser('enum-check');

    const wrongEmailRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: `nonexistent-${runTag}@reliefgrid.test`,
        password,
      })
      .expect(401);

    const wrongPasswordRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        email: user.email,
        password: 'WrongPassword123!',
      })
      .expect(401);

    expect(wrongEmailRes.body.statusCode).toBe(wrongPasswordRes.body.statusCode);
    expect(wrongEmailRes.body.message).toBe(wrongPasswordRes.body.message);
    expect(wrongEmailRes.body.error).toBe(wrongPasswordRes.body.error);
  });
});
