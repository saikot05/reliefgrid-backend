import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DatabaseService } from '../src/database/database.service.js';

describe('Prisma 8 Phase 1 proofs (e2e)', () => {
  let moduleFixture: TestingModule;
  let db: DatabaseService;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    await moduleFixture.init();
    db = moduleFixture.get<DatabaseService>(DatabaseService);

    await db.client.execute(
      db.raw.sql`
        CREATE TABLE IF NOT EXISTS _phase1_proof_tx (
          id INT PRIMARY KEY,
          label TEXT NOT NULL
        )
      `
        .affectedCount()
        .build(),
    );

    await db.client.execute(
      db.raw.sql`
        CREATE TABLE IF NOT EXISTS _phase1_proof_stock (
          id INT PRIMARY KEY,
          available INT NOT NULL
        )
      `
        .affectedCount()
        .build(),
    );
  });

  afterAll(async () => {
    if (db) {
      await db.client.execute(
        db.raw.sql`DROP TABLE IF EXISTS _phase1_proof_tx`
          .affectedCount()
          .build(),
      );
      await db.client.execute(
        db.raw.sql`DROP TABLE IF EXISTS _phase1_proof_stock`
          .affectedCount()
          .build(),
      );
    }
    if (moduleFixture) {
      await moduleFixture.close();
    }
  });

  it('Proof A: executes a raw SQL query via Prisma 8 db.raw.sql + db.query', async () => {
    const plan = db.raw
      .sql`SELECT 1 AS ok, PostGIS_Version() AS postgis_version, current_database() AS db_name`
      .returnsRow({
        ok: 'pg/int4@1',
        postgis_version: 'pg/text@1',
        db_name: 'pg/text@1',
      })
      .build();

    const rows = await db.client.query(plan);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.ok).toBe(1);
    expect(rows[0]?.postgis_version).toEqual(expect.any(String));
    expect(rows[0]?.db_name).toBe('reliefgrid');
  });

  it('Proof B: commits on success and rolls back on error via db.transaction', async () => {
    await db.client.execute(
      db.raw.sql`TRUNCATE TABLE _phase1_proof_tx`.affectedCount().build(),
    );

    const committed = await db.transaction(async (tx) => {
      const insertResult = await tx.execute(
        tx.raw.sql`INSERT INTO _phase1_proof_tx (id, label) VALUES (${1}, ${'committed'})`
          .affectedCount()
          .build(),
      );
      return insertResult.affectedRows;
    });
    expect(committed).toBe(1);

    await expect(
      db.transaction(async (tx) => {
        await tx.execute(
          tx.raw.sql`INSERT INTO _phase1_proof_tx (id, label) VALUES (${2}, ${'rolled-back'})`
            .affectedCount()
            .build(),
        );
        throw new Error('Intentional rollback');
      }),
    ).rejects.toThrow('Intentional rollback');

    const rows = await db.client.query(
      db.raw.sql`SELECT id, label FROM _phase1_proof_tx ORDER BY id`
        .returnsRow({ id: 'pg/int4@1', label: 'pg/text@1' })
        .build(),
    );

    expect(rows).toEqual([{ id: 1, label: 'committed' }]);
  });

  it('Proof C: performs atomic conditional UPDATE ... RETURNING (hit and miss)', async () => {
    await db.client.execute(
      db.raw.sql`TRUNCATE TABLE _phase1_proof_stock`.affectedCount().build(),
    );
    await db.client.execute(
      db.raw.sql`INSERT INTO _phase1_proof_stock (id, available) VALUES (${1}, ${10})`
        .affectedCount()
        .build(),
    );

    const successRows = await db.client.query(
      db.raw.sql`
        UPDATE _phase1_proof_stock
        SET available = available - ${4}
        WHERE id = ${1} AND available >= ${4}
        RETURNING id, available
      `
        .returnsRow({ id: 'pg/int4@1', available: 'pg/int4@1' })
        .build(),
    );
    expect(successRows).toEqual([{ id: 1, available: 6 }]);

    const failedRows = await db.client.query(
      db.raw.sql`
        UPDATE _phase1_proof_stock
        SET available = available - ${8}
        WHERE id = ${1} AND available >= ${8}
        RETURNING id, available
      `
        .returnsRow({ id: 'pg/int4@1', available: 'pg/int4@1' })
        .build(),
    );
    expect(failedRows).toEqual([]);

    const finalRows = await db.client.query(
      db.raw.sql`SELECT id, available FROM _phase1_proof_stock WHERE id = ${1}`
        .returnsRow({ id: 'pg/int4@1', available: 'pg/int4@1' })
        .build(),
    );
    expect(finalRows).toEqual([{ id: 1, available: 6 }]);
  });
});
