import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

const { Client } = pg;

async function main() {
  const databaseUrl = process.env['DATABASE_URL'];
  if (!databaseUrl) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }

  const sqlPath = resolve(
    process.cwd(),
    'db',
    'post-migrate',
    '001_incidents_and_append_only.sql',
  );
  const sql = readFileSync(sqlPath, 'utf8');

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(sql);
    console.log('Applied post-migrate SQL: 001_incidents_and_append_only.sql');
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Post-migrate failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
