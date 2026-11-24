import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pg from 'pg';
import type { AppConfig } from '../config/configuration.js';

const { Pool } = pg;

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: pg.Pool;

  constructor(private readonly configService: ConfigService<AppConfig, true>) {
    const databaseUrl = this.configService.get('databaseUrl', { infer: true });
    this.pool = new Pool({ connectionString: databaseUrl });
  }

  get client(): pg.Pool {
    return this.pool;
  }

  async onModuleInit(): Promise<void> {
    // Test connectivity on startup
    const conn = await this.pool.connect();
    try {
      await conn.query('SELECT 1');
      this.logger.log('Database connection established');
    } finally {
      conn.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
    this.logger.log('Database pool closed');
  }

  /**
   * Execute a raw SQL query and return rows.
   */
  async query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    sql: string,
    values?: unknown[],
  ): Promise<T[]> {
    const result = await this.pool.query<T>(sql, values);
    return result.rows;
  }
}
