import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import postgres, {
  type PostgresClient,
  type PostgresTransactionContext,
  type PostgresTransactionOptions,
} from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from '../../generated/prisma/contract.js';
import type { AppConfig } from '../config/configuration.js';

function loadContractJson(): unknown {
  const candidates = [
    resolve(process.cwd(), 'generated', 'prisma', 'contract.json'),
    resolve(__dirname, '..', '..', 'generated', 'prisma', 'contract.json'),
    resolve(__dirname, '..', '..', '..', 'generated', 'prisma', 'contract.json'),
  ];

  const contractPath = candidates.find((candidate) => existsSync(candidate));
  if (!contractPath) {
    throw new Error(
      'Prisma contract.json not found. Run "npm run prisma:emit" first.',
    );
  }

  return JSON.parse(readFileSync(contractPath, 'utf8')) as unknown;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly prisma: PostgresClient<Contract>;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    const databaseUrl = this.configService.get('databaseUrl', { infer: true });
    const contract = contractFromJson<Contract>(
      loadContractJson() as Parameters<typeof contractFromJson<Contract>>[0],
    );
    this.prisma = postgres({
      contract,
      url: databaseUrl,
    });
  }

  get client(): PostgresClient<Contract> {
    return this.prisma;
  }

  get raw(): PostgresClient<Contract>['raw'] {
    return this.prisma.raw;
  }

  async onModuleInit(): Promise<void> {
    await this.prisma.connect();
    await this.ping();
    this.logger.log('Prisma 8 Postgres connection established');
  }

  async onModuleDestroy(): Promise<void> {
    await this.prisma.close();
    this.logger.log('Prisma 8 Postgres client closed');
  }

  async ping(): Promise<void> {
    const plan = this.prisma.raw.sql`SELECT 1 AS ok`
      .returnsRow({ ok: 'pg/int4@1' })
      .build();
    await this.prisma.query(plan);
  }

  async getPostgisVersion(): Promise<string | null> {
    const plan = this.prisma.raw
      .sql`SELECT PostGIS_Version() AS postgis_version`
      .returnsRow({ postgis_version: 'pg/text@1' })
      .build();
    const rows = await this.prisma.query(plan);
    return rows[0]?.postgis_version ?? null;
  }

  async transaction<R>(
    fn: (tx: PostgresTransactionContext<Contract>) => PromiseLike<R>,
    options?: PostgresTransactionOptions,
  ): Promise<R> {
    return this.prisma.transaction(fn, options);
  }
}
