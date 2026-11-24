# ReliefGrid Backend

Disaster response and resource coordination platform — NestJS API.

## Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 26 |
| Framework | NestJS 12 |
| Language | TypeScript 6 |
| ORM | Prisma 8 (`@prisma/orm-postgres`) |
| Database | PostgreSQL 18 + PostGIS |
| Validation | class-validator · class-transformer · Zod |
| Docs | Swagger / OpenAPI (`/api/v1/docs`) |

## Getting started

### 1. Prerequisites

- Node.js ≥ 18 (v26 recommended)
- PostgreSQL 18 with PostGIS extension
- Docker Desktop (optional — for the provided `docker-compose.yml`)

### 2. Environment

```bash
cp .env.example .env
# Edit .env — set DATABASE_URL with your PostgreSQL credentials
```

### 3. Install dependencies

```bash
npm install
```

### 4. Database setup

```bash
# Create the database (if not already created)
createdb reliefgrid

# Enable PostGIS (run as superuser in psql)
# CREATE EXTENSION IF NOT EXISTS postgis;

# Run Prisma migrations
npx prisma migrate dev --name init
```

### 5. Start development server

```bash
npm run start:dev
# API: http://localhost:3001/api/v1
# Docs: http://localhost:3001/api/v1/docs
# Health: http://localhost:3001/api/v1/health
```

### 6. Run tests

```bash
npm test          # unit tests
npm run test:e2e  # end-to-end tests (requires running DB)
npm run typecheck # TypeScript type checking
```

### 7. Build for production

```bash
npm run build
npm run start:prod
```

## Docker (PostgreSQL + PostGIS)

```bash
docker compose up -d
```

This starts a PostGIS-enabled PostgreSQL instance on port 5432.

## Project structure

```
src/
  config/          # Environment configuration & validation
  database/        # DatabaseService (pg Pool wrapper)
  health/          # GET /api/v1/health endpoint
  common/
    filters/       # Global HTTP exception filter
  main.ts          # Application bootstrap
prisma/
  schema.prisma    # Prisma schema (Phase 1 minimal)
prisma.config.ts   # Prisma 8 configuration
```
