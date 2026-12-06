import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { param } from '@prisma/orm-postgres/relational-core/expression';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import type { Server } from 'http';
import { AppModule } from '../src/app.module.js';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter.js';
import { DatabaseService } from '../src/database/database.service.js';

describe('Incidents API (e2e)', () => {
  let app: INestApplication<Server>;
  let db: DatabaseService;
  let jwtService: JwtService;
  const runTag = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];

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
    jwtService = moduleFixture.get<JwtService>(JwtService);
  });

  afterAll(async () => {
    if (db) {
      for (const userId of createdUserIds) {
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

  async function createActorWithToken(
    role: 'VOLUNTEER' | 'EMERGENCY_COORDINATOR',
  ): Promise<{ token: string; orgId: string }> {
    const userId = randomUUID();
    const orgId = randomUUID();
    const email = `inc-${role.toLowerCase()}-${runTag}-${userId.slice(0, 6)}@reliefgrid.test`;
    const hash = await bcrypt.hash('StrongPassword123!', 10);

    await db.client.execute(
      db.raw.sql`
        INSERT INTO "organizations" (id, name, slug, type, is_active)
        VALUES (${orgId}::uuid, ${'Inc E2E Org'}, ${`inc-org-${runTag}-${orgId.slice(0, 6)}`}, 'NGO', true)
      `
        .affectedCount()
        .build(),
    );
    createdOrgIds.push(orgId);

    await db.client.execute(
      db.raw.sql`
        INSERT INTO "users" (id, email, password_hash, full_name, global_role, is_active)
        VALUES (${userId}::uuid, ${email}, ${hash}, 'Inc E2E User', 'USER', true)
      `
        .affectedCount()
        .build(),
    );
    createdUserIds.push(userId);

    await db.client.execute(
      db.raw.sql`
        INSERT INTO "memberships" (id, user_id, organization_id, role, status, scope_type)
        VALUES (
          ${randomUUID()}::uuid,
          ${userId}::uuid,
          ${orgId}::uuid,
          ${role},
          'ACTIVE',
          ${param(role === 'EMERGENCY_COORDINATOR' ? 'GLOBAL' : null, { codecId: 'pg/text@1' })}
        )
      `
        .affectedCount()
        .build(),
    );

    const token = jwtService.sign({ sub: userId, email, globalRole: 'USER' });
    return { token, orgId };
  }

  it('rejects unauthenticated access to GET /api/v1/incidents', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/incidents')
      .expect(401);
  });

  it('rejects unauthenticated access to POST /api/v1/incidents', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/incidents')
      .send({
        title: 'Unauthorized Incident',
        description: 'Should be rejected',
        category: 'FLOOD',
        severity: 'HIGH',
        locationName: 'Dhaka',
        regionId: randomUUID(),
        latitude: 23.8103,
        longitude: 90.4125,
      })
      .expect(401);
  });

  it('rejects unauthenticated access to GET /api/v1/incidents/nearby', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/incidents/nearby?latitude=23.8103&longitude=90.4125')
      .expect(401);
  });

  it('returns 403 when a VOLUNTEER attempts to access incident endpoints', async () => {
    const { token, orgId } = await createActorWithToken('VOLUNTEER');

    await request(app.getHttpServer())
      .get('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .send({
        title: 'Volunteer Incident Attempt',
        description: 'Should be forbidden',
        category: 'FLOOD',
        severity: 'HIGH',
        locationName: 'Dhaka',
        regionId: randomUUID(),
        latitude: 23.8103,
        longitude: 90.4125,
      })
      .expect(403);
  });

  it('validates latitude, longitude, numeric fields, and enums on POST /api/v1/incidents', async () => {
    const { token, orgId } = await createActorWithToken('EMERGENCY_COORDINATOR');

    const basePayload = {
      title: 'Validation Test Incident',
      description: 'Testing DTO validation',
      category: 'FLOOD',
      severity: 'HIGH',
      locationName: 'Dhaka',
      regionId: randomUUID(),
      latitude: 23.8103,
      longitude: 90.4125,
      affectedPopulation: 100,
    };

    // Latitude out of range (> 90)
    await request(app.getHttpServer())
      .post('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .send({ ...basePayload, latitude: 95 })
      .expect(400);

    // Longitude out of range (< -180)
    await request(app.getHttpServer())
      .post('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .send({ ...basePayload, longitude: -185 })
      .expect(400);

    // Negative affectedPopulation
    await request(app.getHttpServer())
      .post('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .send({ ...basePayload, affectedPopulation: -5 })
      .expect(400);

    // Non-numeric affectedPopulation
    await request(app.getHttpServer())
      .post('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .send({ ...basePayload, affectedPopulation: 'many' })
      .expect(400);

    // Invalid category
    await request(app.getHttpServer())
      .post('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .send({ ...basePayload, category: 'METEOR' })
      .expect(400);
  });

  it('confirms DatabaseService is connected and PostGIS is available', async () => {
    const version = await db.getPostgisVersion();
    expect(version).toEqual(expect.any(String));
  });

  it('creates an incident, queries GET /api/v1/incidents/nearby, and blocks UPDATE/DELETE on incident_history', async () => {
    const { token, orgId } = await createActorWithToken('EMERGENCY_COORDINATOR');
    const regionId = randomUUID();
    const regionCode = `E2E-${runTag}-${regionId.slice(0, 6)}`;
    const regionName = `E2E Region ${runTag}-${regionId.slice(0, 6)}`;

    await db.client.execute(
      db.raw.sql`
        INSERT INTO "regions" (id, code, name)
        VALUES (${regionId}::uuid, ${regionCode}, ${regionName})
      `
        .affectedCount()
        .build(),
    );

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/incidents')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .send({
        title: `PostGIS Flood ${runTag}`,
        description: 'E2E PostGIS nearby verification',
        category: 'FLOOD',
        severity: 'HIGH',
        locationName: 'Sylhet Sadar',
        regionId,
        latitude: 24.8949,
        longitude: 91.8687,
        affectedPopulation: 250,
      })
      .expect(201);

    const incidentId = createRes.body.id as string;
    expect(incidentId).toEqual(expect.any(String));

    const nearbyRes = await request(app.getHttpServer())
      .get('/api/v1/incidents/nearby?latitude=24.8949&longitude=91.8687&radiusKm=10')
      .set('Authorization', `Bearer ${token}`)
      .set('x-organization-id', orgId)
      .expect(200);

    const found = (nearbyRes.body as Array<{ id: string; distance_meters: number }>).find(
      (item) => item.id === incidentId,
    );
    expect(found).toBeDefined();
    expect(found!.distance_meters).toBeLessThan(100);

    await expect(
      db.client.execute(
        db.raw.sql`UPDATE "incident_history" SET note = 'TAMPERED' WHERE incident_id = ${incidentId}::uuid`
          .affectedCount()
          .build(),
      ),
    ).rejects.toThrow(/append-only/i);

    await expect(
      db.client.execute(
        db.raw.sql`DELETE FROM "incident_history" WHERE incident_id = ${incidentId}::uuid`
          .affectedCount()
          .build(),
      ),
    ).rejects.toThrow(/append-only/i);
  });
});
