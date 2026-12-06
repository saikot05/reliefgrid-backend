# ReliefGrid Backend

Disaster response and resource coordination platform — NestJS API.

## Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js |
| Framework | NestJS 12 |
| Language | TypeScript 6.0.3 (exact pin) |
| ORM | Prisma 8 (`prisma` 8.0.0-rc.35, `@prisma/orm-postgres` 8.0.0-rc.25) |
| Database | PostgreSQL 17 + PostGIS 3.5 (`postgis/postgis:17-3.5` via Docker) |
| Validation | class-validator · class-transformer · Zod |
| Docs | Swagger / OpenAPI (`/api/v1/docs`) |

## Getting started

### 1. Prerequisites

- Node.js ≥ 22 (v24/v26 recommended)
- Docker Desktop (running `postgis/postgis:17-3.5` on host port `5433`)

### 2. Environment

```bash
cp .env.example .env
# Edit .env — set POSTGRES_PASSWORD and DATABASE_URL (port 5433) locally.
```

Required variables in `reliefgrid-backend/.env` (never commit `.env`):
- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` (default `5433`)
- `DATABASE_URL` (`postgresql://<user>:<password>@localhost:5433/<db>`)
- `NODE_ENV`, `PORT` (`3001`), `FRONTEND_URL` (`http://localhost:3000`), `API_PREFIX` (`api/v1`)

### 3. Install dependencies

```bash
npm install
```

### 4. Docker PostGIS & Prisma 8 setup

Start the PostGIS container from the workspace root using `reliefgrid-backend/.env`:

```bash
docker compose --env-file reliefgrid-backend/.env up -d
```

Emit the Prisma 8 contract, apply the initial PostGIS-only migration, and verify:

```bash
npm run prisma:emit
npx prisma db migrate
npx prisma db verify
```

### 5. Start development server

```bash
npm run start:dev
# API: http://localhost:3001/api/v1
# Docs: http://localhost:3001/api/v1/docs
# Health: http://localhost:3001/api/v1/health
```

### 6. Run tests & checks

```bash
npm run typecheck # TypeScript check (tsc --noEmit)
npm test          # Unit tests
npm run test:e2e  # E2E health + Prisma 8 proof tests (requires Docker PostGIS)
npm run build     # Production build
npm run start:prod
```

## Phase 1 Prisma 8 Proof Results

Verified in `test/prisma-proof.e2e-spec.ts` against Docker `postgis/postgis:17-3.5` on port `5433`:
- **Proof A (Raw SQL):** `db.raw.sql\`...\`.returnsRow({ ... }).build()` executed via `db.client.query(plan)` — verified `SELECT 1`, `PostGIS_Version()`, and `current_database() = 'reliefgrid'`.
- **Proof B (Transaction):** `db.transaction(async (tx) => ...)` — verified commit persistence on success and full rollback on thrown error.
- **Proof C (Atomic conditional `UPDATE ... RETURNING`):** `UPDATE ... WHERE id = $1 AND available >= $2 RETURNING id, available` via `db.raw.sql` + `db.client.query(plan)` — verified 1 row returned (`available: 6`) when condition holds and `[]` (0 rows, unchanged `6`) when condition fails.

## Project structure

```text
src/
  config/          # Environment configuration & validation
  database/        # DatabaseService (Prisma 8 PostgresClient lifecycle & queries)
  health/          # GET /api/v1/health endpoint
  common/
    filters/       # Global HTTP exception filter
  main.ts          # Application bootstrap
prisma/
  schema.prisma    # Prisma 8 contract source (// use prisma-8)
migrations/        # Prisma 8 migration packages & contract snapshots
prisma.config.ts   # Prisma 8 configuration
test/              # E2E health & Prisma 8 proof tests
```

## Fresh Database / CI / Production Setup

On any fresh database (local, CI, or production), run:

```bash
npm run db:setup
```

This runs `prisma db migrate` followed by `npm run db:post-migrate` (`db/post-migrate/001_incidents_and_append_only.sql`).

**Why:** Prisma 8 RC's migration planner takes the shortest path from an empty database to the target contract hash and skips self-edge data migrations (`20261126T1353_audit_logs_append_only_restore` and `20261206T1555_incidents_postgis_and_history_append_only`). The post-migrate SQL script is idempotent and ensures `incidents.geog`, `incidents_geog_gist_idx`, `sync_incidents_geog_trigger`, and the append-only triggers on `audit_logs` and `incident_history` are always present.


## Environment Variables

Required/supported variable names (see `.env.example` for structure):

- `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`
- `DATABASE_URL`
- `NODE_ENV`, `PORT`, `FRONTEND_URL`, `API_PREFIX`
- `JWT_ACCESS_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_DAYS`
- `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_LOGIN_MAX`, `RATE_LIMIT_REGISTER_MAX`, `RATE_LIMIT_REFRESH_MAX`
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` (development only)
