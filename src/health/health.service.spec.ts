import { Test, TestingModule } from '@nestjs/testing';
import { ConfigModule } from '@nestjs/config';
import { HealthService } from './health.service.js';
import { DatabaseService } from '../database/database.service.js';

describe('HealthService', () => {
  let service: HealthService;
  let dbService: {
    ping: jest.MockedFunction<DatabaseService['ping']>;
    getPostgisVersion: jest.MockedFunction<
      DatabaseService['getPostgisVersion']
    >;
  };

  beforeEach(async () => {
    dbService = {
      ping: jest.fn(),
      getPostgisVersion: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      ],
      providers: [
        HealthService,
        { provide: DatabaseService, useValue: dbService },
      ],
    }).compile();

    service = module.get<HealthService>(HealthService);
  });

  it('returns ok when DB and PostGIS are available', async () => {
    dbService.ping.mockResolvedValueOnce(undefined);
    dbService.getPostgisVersion.mockResolvedValueOnce('3.5.0');

    const result = await service.getHealth();
    expect(result.status).toBe('ok');
    expect(result.database).toBe('connected');
    expect(result.postgis).toBe('3.5.0');
  });

  it('returns degraded when PostGIS is unavailable', async () => {
    dbService.ping.mockResolvedValueOnce(undefined);
    dbService.getPostgisVersion.mockRejectedValueOnce(
      new Error('function postgis_version() does not exist'),
    );

    const result = await service.getHealth();
    expect(result.status).toBe('degraded');
    expect(result.database).toBe('connected');
    expect(result.postgis).toBeNull();
  });

  it('returns down when DB is unreachable', async () => {
    dbService.ping.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    const result = await service.getHealth();
    expect(result.status).toBe('down');
    expect(result.database).toBe('disconnected');
  });
});
