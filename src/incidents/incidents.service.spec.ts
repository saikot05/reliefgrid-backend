import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import type { AuthenticatedUser } from '../auth/get-user.decorator.js';
import type { DatabaseService } from '../database/database.service.js';
import { IncidentsService, type IncidentRecord } from './incidents.service.js';

function makeRawBuilder() {
  const chain = {
    returnsRow: () => chain,
    affectedCount: () => chain,
    build: () => ({ sql: 'MOCK' }),
  };
  return {
    sql: () => chain,
  };
}

describe('IncidentsService', () => {
  const orgId = '11111111-1111-4111-8111-111111111111';
  const otherOrgId = '22222222-2222-4222-8222-222222222222';
  const regionId = '33333333-3333-4333-8333-333333333333';
  const otherRegionId = '44444444-4444-4444-8444-444444444444';
  const incidentId = '55555555-5555-4555-8555-555555555555';

  const adminActor: AuthenticatedUser = {
    id: '99999999-9999-4999-8999-999999999999',
    email: 'admin@reliefgrid.org',
    full_name: 'System Admin',
    phone: null,
    global_role: 'SYSTEM_ADMIN',
    is_active: true,
  };

  const regionalCoordinator: AuthenticatedUser = {
    id: '88888888-8888-4888-8888-888888888888',
    email: 'coord@reliefgrid.org',
    full_name: 'Regional Coordinator',
    phone: null,
    global_role: 'USER',
    is_active: true,
    activeMembership: {
      id: '77777777-7777-4777-8777-777777777777',
      user_id: '88888888-8888-4888-8888-888888888888',
      organization_id: orgId,
      role: 'EMERGENCY_COORDINATOR',
      status: 'ACTIVE',
      scope_type: 'REGIONAL',
      scope_region_id: regionId,
      created_at: new Date(),
      updated_at: new Date(),
    },
  };

  const sampleIncident: IncidentRecord = {
    id: incidentId,
    title: 'Flash Flood',
    description: 'Severe flooding in Ward 4',
    category: 'FLOOD',
    severity: 'HIGH',
    status: 'REPORTED',
    location_name: 'Sylhet Sadar',
    region_id: regionId,
    latitude: 24.8949,
    longitude: 91.8687,
    affected_population: 500,
    created_by_id: regionalCoordinator.id,
    organization_id: orgId,
    reported_at: new Date(),
    deleted_at: null,
    created_at: new Date(),
    updated_at: new Date(),
  };

  let service: IncidentsService;
  let txQueryMock: jest.Mock;
  let clientQueryMock: jest.Mock;
  let auditLogAppendMock: jest.Mock;

  beforeEach(() => {
    txQueryMock = jest.fn();
    clientQueryMock = jest.fn();
    auditLogAppendMock = jest.fn().mockResolvedValue(undefined);

    const raw = makeRawBuilder();
    const dbMock = {
      client: {
        raw,
        query: clientQueryMock,
      },
      transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({ raw, query: txQueryMock }),
      ),
    } as unknown as DatabaseService;

    const auditMock = {
      logAppend: auditLogAppendMock,
    } as unknown as AuditLogsService;

    service = new IncidentsService(dbMock, auditMock);
  });

  it('creates an incident, writes initial REPORTED history, and logs audit entry', async () => {
    txQueryMock
      .mockResolvedValueOnce([{ id: orgId, is_active: true }]) // org check
      .mockResolvedValueOnce([{ id: regionId }]) // region check
      .mockResolvedValueOnce([sampleIncident]) // insert incident
      .mockResolvedValueOnce([]); // insert incident_history

    const result = await service.create(
      {
        title: 'Flash Flood',
        description: 'Severe flooding in Ward 4',
        category: 'FLOOD',
        severity: 'HIGH',
        locationName: 'Sylhet Sadar',
        regionId,
        latitude: 24.8949,
        longitude: 91.8687,
        affectedPopulation: 500,
      },
      regionalCoordinator,
    );

    expect(result.status).toBe('REPORTED');
    expect(result.organization_id).toBe(orgId);
    expect(txQueryMock).toHaveBeenCalledTimes(4);
    expect(auditLogAppendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: regionalCoordinator.id,
        action: 'INCIDENT_CREATE',
        entityType: 'Incident',
        entityId: incidentId,
        organizationId: orgId,
      }),
      expect.anything(),
    );
  });

  it('denies creating an incident for another organization', async () => {
    await expect(
      service.create(
        {
          title: 'Test',
          description: 'Desc',
          category: 'FIRE',
          severity: 'LOW',
          locationName: 'Loc',
          regionId,
          latitude: 23.8,
          longitude: 90.4,
          organizationId: otherOrgId,
        },
        regionalCoordinator,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('denies regional coordinator from creating an incident outside their region', async () => {
    await expect(
      service.create(
        {
          title: 'Test',
          description: 'Desc',
          category: 'FIRE',
          severity: 'LOW',
          locationName: 'Loc',
          regionId: otherRegionId,
          latitude: 23.8,
          longitude: 90.4,
        },
        regionalCoordinator,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('requires organizationId for SYSTEM_ADMIN when creating an incident', async () => {
    await expect(
      service.create(
        {
          title: 'Test',
          description: 'Desc',
          category: 'FIRE',
          severity: 'LOW',
          locationName: 'Loc',
          regionId,
          latitude: 23.8,
          longitude: 90.4,
        },
        adminActor,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('denies cross-organization access on findOne', async () => {
    clientQueryMock.mockResolvedValueOnce([
      { ...sampleIncident, organization_id: otherOrgId },
    ]);

    await expect(
      service.findOne(incidentId, regionalCoordinator),
    ).rejects.toThrow(ForbiddenException);
  });

  it('throws NotFoundException when incident does not exist or is soft-deleted', async () => {
    clientQueryMock.mockResolvedValueOnce([]);

    await expect(service.findOne(incidentId, adminActor)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('enforces valid status transition REPORTED -> VERIFIED and writes history + audit', async () => {
    const verified = { ...sampleIncident, status: 'VERIFIED' as const };
    txQueryMock
      .mockResolvedValueOnce([sampleIncident]) // findRawById
      .mockResolvedValueOnce([verified]) // update status
      .mockResolvedValueOnce([]); // appendHistory

    const result = await service.updateStatus(
      incidentId,
      { status: 'VERIFIED', note: 'Confirmed by field team' },
      regionalCoordinator,
    );

    expect(result.status).toBe('VERIFIED');
    expect(auditLogAppendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'INCIDENT_STATUS_CHANGE',
        beforeState: { status: 'REPORTED' },
        afterState: { status: 'VERIFIED', note: 'Confirmed by field team' },
      }),
      expect.anything(),
    );
  });

  it('rejects invalid status transition REPORTED -> ACTIVE', async () => {
    txQueryMock.mockResolvedValueOnce([sampleIncident]);

    await expect(
      service.updateStatus(
        incidentId,
        { status: 'ACTIVE' },
        regionalCoordinator,
      ),
    ).rejects.toThrow(BadRequestException);
    expect(auditLogAppendMock).not.toHaveBeenCalled();
  });

  it('rejects any transition out of terminal CLOSED status', async () => {
    txQueryMock.mockResolvedValueOnce([
      { ...sampleIncident, status: 'CLOSED' },
    ]);

    await expect(
      service.updateStatus(incidentId, { status: 'ACTIVE' }, adminActor),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects metadata updates on CLOSED incidents', async () => {
    txQueryMock.mockResolvedValueOnce([
      { ...sampleIncident, status: 'CLOSED' },
    ]);

    await expect(
      service.update(incidentId, { title: 'Updated' }, adminActor),
    ).rejects.toThrow(BadRequestException);
  });

  it('propagates rollback error if history insertion fails during status transition', async () => {
    const verified = { ...sampleIncident, status: 'VERIFIED' as const };
    txQueryMock
      .mockResolvedValueOnce([sampleIncident])
      .mockResolvedValueOnce([verified])
      .mockRejectedValueOnce(new Error('History write failed'));

    await expect(
      service.updateStatus(
        incidentId,
        { status: 'VERIFIED' },
        regionalCoordinator,
      ),
    ).rejects.toThrow('History write failed');
    expect(auditLogAppendMock).not.toHaveBeenCalled();
  });

  it('soft-deletes an incident and records INCIDENT_SOFT_DELETE audit log', async () => {
    const deleted = { ...sampleIncident, deleted_at: new Date() };
    txQueryMock
      .mockResolvedValueOnce([sampleIncident])
      .mockResolvedValueOnce([deleted]);

    const result = await service.softDelete(incidentId, adminActor);

    expect(result.deleted_at).toBeInstanceOf(Date);
    expect(auditLogAppendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'INCIDENT_SOFT_DELETE',
        entityId: incidentId,
      }),
      expect.anything(),
    );
  });

  it('denies regional coordinator access to an incident in another region', async () => {
    const otherRegionIncident = { ...sampleIncident, region_id: otherRegionId };
    clientQueryMock.mockResolvedValueOnce([otherRegionIncident]);

    await expect(
      service.findOne(incidentId, regionalCoordinator),
    ).rejects.toThrow(ForbiddenException);

    txQueryMock.mockResolvedValueOnce([otherRegionIncident]);
    await expect(
      service.update(incidentId, { title: 'Blocked' }, regionalCoordinator),
    ).rejects.toThrow(ForbiddenException);

    txQueryMock.mockResolvedValueOnce([otherRegionIncident]);
    await expect(
      service.updateStatus(
        incidentId,
        { status: 'VERIFIED' },
        regionalCoordinator,
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('writes incident history for VERIFIED -> ACTIVE -> RESOLVED -> CLOSED transitions', async () => {
    const transitions = [
      ['VERIFIED', 'ACTIVE'],
      ['ACTIVE', 'RESOLVED'],
      ['RESOLVED', 'CLOSED'],
    ] as const;

    for (const [fromStatus, toStatus] of transitions) {
      const current = { ...sampleIncident, status: fromStatus };
      const next = { ...sampleIncident, status: toStatus };
      txQueryMock
        .mockResolvedValueOnce([current])
        .mockResolvedValueOnce([next])
        .mockResolvedValueOnce([]);

      const result = await service.updateStatus(
        incidentId,
        { status: toStatus, note: `Transition to ${toStatus}` },
        regionalCoordinator,
      );

      expect(result.status).toBe(toStatus);
    }
  });
});
