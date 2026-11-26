import { BadRequestException } from '@nestjs/common';
import { MembershipsService } from './memberships.service.js';
import type { DatabaseService } from '../database/database.service.js';

describe('MembershipsService', () => {
  let service: MembershipsService;

  beforeEach(() => {
    const mockDb = {
      client: {
        raw: { sql: jest.fn() },
        query: jest.fn(),
      },
    };
    service = new MembershipsService(mockDb as unknown as DatabaseService);
  });

  it('rejects EMERGENCY_COORDINATOR without scopeType', async () => {
    await expect(
      service.create({
        userId: '11111111-1111-4111-8111-111111111111',
        organizationId: '22222222-2222-4222-8222-222222222222',
        role: 'EMERGENCY_COORDINATOR',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects REGIONAL coordinator without scopeRegionId', async () => {
    await expect(
      service.create({
        userId: '11111111-1111-4111-8111-111111111111',
        organizationId: '22222222-2222-4222-8222-222222222222',
        role: 'EMERGENCY_COORDINATOR',
        scopeType: 'REGIONAL',
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
