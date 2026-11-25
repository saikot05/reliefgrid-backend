import { Injectable, Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';

export interface HealthStatus {
  status: 'ok' | 'degraded' | 'down';
  environment: string;
  database: 'connected' | 'disconnected';
  postgis: string | null;
  timestamp: string;
  uptime: number;
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly db: DatabaseService) {}

  async getHealth(): Promise<HealthStatus> {
    const environment = process.env['NODE_ENV'] ?? 'development';
    let database: 'connected' | 'disconnected' = 'disconnected';
    let postgis: string | null = null;
    let status: 'ok' | 'degraded' | 'down' = 'down';

    try {
      await this.db.ping();
      database = 'connected';

      try {
        postgis = await this.db.getPostgisVersion();
      } catch {
        this.logger.warn('PostGIS extension not available');
        postgis = null;
      }

      status = postgis !== null ? 'ok' : 'degraded';
    } catch (err) {
      this.logger.error('Database health check failed', err);
      status = 'down';
    }

    return {
      status,
      environment,
      database,
      postgis,
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
    };
  }
}
