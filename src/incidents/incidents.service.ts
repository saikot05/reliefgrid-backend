import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { param } from '@prisma/orm-postgres/relational-core/expression';
import {
  AuditLogsService,
  type SqlExecutor,
} from '../audit-logs/audit-logs.service.js';
import type { AuthenticatedUser } from '../auth/get-user.decorator.js';
import { DatabaseService } from '../database/database.service.js';
import {
  INCIDENT_STATUS_TRANSITIONS,
  type IncidentCategory,
  type IncidentSortField,
  type IncidentStatus,
  type SeverityLevel,
} from './incidents.constants.js';
import type {
  CreateIncidentDto,
  NearbyIncidentsDto,
  QueryIncidentsDto,
  UpdateIncidentDto,
  UpdateIncidentStatusDto,
} from './dto/incident.dto.js';

export interface IncidentRecord {
  id: string;
  title: string;
  description: string;
  category: IncidentCategory;
  severity: SeverityLevel;
  status: IncidentStatus;
  location_name: string;
  region_id: string;
  latitude: number;
  longitude: number;
  affected_population: number;
  created_by_id: string;
  organization_id: string;
  reported_at: Date;
  deleted_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface NearbyIncidentRecord extends IncidentRecord {
  distance_meters: number;
}

export interface IncidentHistoryRecord {
  id: string;
  incident_id: string;
  from_status: IncidentStatus | null;
  to_status: IncidentStatus;
  actor_id: string;
  note: string | null;
  created_at: Date;
}

export interface PaginatedIncidentsResult {
  items: IncidentRecord[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

const INCIDENT_ROW_SPEC = {
  id: 'pg/uuid@1',
  title: 'pg/text@1',
  description: 'pg/text@1',
  category: 'pg/text@1',
  severity: 'pg/text@1',
  status: 'pg/text@1',
  location_name: 'pg/text@1',
  region_id: 'pg/uuid@1',
  latitude: 'pg/float8@1',
  longitude: 'pg/float8@1',
  affected_population: 'pg/int4@1',
  created_by_id: 'pg/uuid@1',
  organization_id: 'pg/uuid@1',
  reported_at: 'pg/timestamptz-date@1',
  deleted_at: 'pg/timestamptz-date@1',
  created_at: 'pg/timestamptz-date@1',
  updated_at: 'pg/timestamptz-date@1',
} as const;

const NEARBY_INCIDENT_ROW_SPEC = {
  ...INCIDENT_ROW_SPEC,
  distance_meters: 'pg/float8@1',
} as const;

const INCIDENT_HISTORY_ROW_SPEC = {
  id: 'pg/uuid@1',
  incident_id: 'pg/uuid@1',
  from_status: 'pg/text@1',
  to_status: 'pg/text@1',
  actor_id: 'pg/uuid@1',
  note: 'pg/text@1',
  created_at: 'pg/timestamptz-date@1',
} as const;

const SORT_COLUMN_MAP: Record<IncidentSortField, string> = {
  reportedAt: 'reported_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  severity: 'severity',
  status: 'status',
  affectedPopulation: 'affected_population',
  title: 'title',
};

@Injectable()
export class IncidentsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  async create(
    dto: CreateIncidentDto,
    actor: AuthenticatedUser,
    headerOrganizationId?: string,
  ): Promise<IncidentRecord> {
    const organizationId = this.resolveWriteOrganizationId(
      actor,
      dto.organizationId ?? headerOrganizationId,
    );
    this.assertRegionWriteScope(actor, dto.regionId);

    return this.databaseService.transaction(async (tx) => {
      await this.assertOrganizationActive(organizationId, tx);
      await this.assertRegionExists(dto.regionId, tx);

      const id = randomUUID();
      const affectedPopulation = dto.affectedPopulation ?? 0;

      const insertPlan = tx.raw.sql`
        INSERT INTO "incidents" (
          id,
          title,
          description,
          category,
          severity,
          status,
          location_name,
          region_id,
          latitude,
          longitude,
          affected_population,
          created_by_id,
          organization_id
        )
        VALUES (
          ${param(id, { codecId: 'pg/uuid@1' })},
          ${param(dto.title.trim(), { codecId: 'pg/text@1' })},
          ${param(dto.description.trim(), { codecId: 'pg/text@1' })},
          ${param(dto.category, { codecId: 'pg/text@1' })},
          ${param(dto.severity, { codecId: 'pg/text@1' })},
          'REPORTED',
          ${param(dto.locationName.trim(), { codecId: 'pg/text@1' })},
          ${param(dto.regionId, { codecId: 'pg/uuid@1' })},
          ${param(dto.latitude, { codecId: 'pg/float8@1' })},
          ${param(dto.longitude, { codecId: 'pg/float8@1' })},
          ${param(affectedPopulation, { codecId: 'pg/int4@1' })},
          ${param(actor.id, { codecId: 'pg/uuid@1' })},
          ${param(organizationId, { codecId: 'pg/uuid@1' })}
        )
        RETURNING
          id, title, description, category, severity, status,
          location_name, region_id,
          latitude::float8 AS latitude,
          longitude::float8 AS longitude,
          affected_population, created_by_id, organization_id,
          reported_at, deleted_at, created_at, updated_at
      `
        .returnsRow(INCIDENT_ROW_SPEC)
        .build();

      const rows = await tx.query(insertPlan);
      const incident = rows[0] as unknown as IncidentRecord;

      await this.appendHistory(
        {
          incidentId: incident.id,
          fromStatus: null,
          toStatus: 'REPORTED',
          actorId: actor.id,
          note: 'Incident reported',
        },
        tx,
      );

      await this.auditLogsService.logAppend(
        {
          actorId: actor.id,
          action: 'INCIDENT_CREATE',
          entityType: 'Incident',
          entityId: incident.id,
          organizationId,
          afterState: {
            title: incident.title,
            category: incident.category,
            severity: incident.severity,
            status: incident.status,
            region_id: incident.region_id,
            affected_population: incident.affected_population,
          },
        },
        tx,
      );

      return incident;
    });
  }

  async findAll(
    query: QueryIncidentsDto,
    actor: AuthenticatedUser,
  ): Promise<PaginatedIncidentsResult> {
    const scope = this.resolveReadScope(actor, query.organizationId, query.regionId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const offset = (page - 1) * limit;
    const searchPattern = query.search ? `%${query.search.trim()}%` : null;
    const sortColumn = SORT_COLUMN_MAP[query.sortBy ?? 'reportedAt'];
    const sortDir = query.sortOrder === 'asc' ? 'ASC' : 'DESC';

    const countPlan = this.databaseService.client.raw.sql`
      SELECT COUNT(*)::int4 AS total
      FROM "incidents"
      WHERE deleted_at IS NULL
        AND (${param(scope.organizationId, { codecId: 'pg/uuid@1' })}::uuid IS NULL OR organization_id = ${param(scope.organizationId, { codecId: 'pg/uuid@1' })})
        AND (${param(scope.regionId, { codecId: 'pg/uuid@1' })}::uuid IS NULL OR region_id = ${param(scope.regionId, { codecId: 'pg/uuid@1' })})
        AND (${param(query.status ?? null, { codecId: 'pg/text@1' })}::text IS NULL OR status = ${param(query.status ?? null, { codecId: 'pg/text@1' })})
        AND (${param(query.category ?? null, { codecId: 'pg/text@1' })}::text IS NULL OR category = ${param(query.category ?? null, { codecId: 'pg/text@1' })})
        AND (${param(query.severity ?? null, { codecId: 'pg/text@1' })}::text IS NULL OR severity = ${param(query.severity ?? null, { codecId: 'pg/text@1' })})
        AND (
          ${param(searchPattern, { codecId: 'pg/text@1' })}::text IS NULL
          OR title ILIKE ${param(searchPattern, { codecId: 'pg/text@1' })}
          OR description ILIKE ${param(searchPattern, { codecId: 'pg/text@1' })}
          OR location_name ILIKE ${param(searchPattern, { codecId: 'pg/text@1' })}
        )
    `
      .returnsRow({ total: 'pg/int4@1' })
      .build();

    const countRows = await this.databaseService.client.query(countPlan);
    const total = countRows[0]?.total ?? 0;

    // sortColumn and sortDir are strictly whitelisted via SORT_COLUMN_MAP and literal 'ASC'/'DESC'
    const listSql = this.buildPaginatedListQuery(
      scope,
      query,
      searchPattern,
      sortColumn,
      sortDir,
      limit,
      offset,
    );
    const rows = await this.databaseService.client.query(listSql);

    return {
      items: rows as unknown as IncidentRecord[],
      meta: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async findNearby(
    query: NearbyIncidentsDto,
    actor: AuthenticatedUser,
  ): Promise<NearbyIncidentRecord[]> {
    const scope = this.resolveReadScope(actor, query.organizationId, undefined);
    const radiusMeters = (query.radiusKm ?? 50) * 1000;
    const limit = query.limit ?? 20;

    const plan = this.databaseService.client.raw.sql`
      SELECT
        id, title, description, category, severity, status,
        location_name, region_id,
        latitude::float8 AS latitude,
        longitude::float8 AS longitude,
        affected_population, created_by_id, organization_id,
        reported_at, deleted_at, created_at, updated_at,
        ST_Distance(
          geog,
          ST_SetSRID(
            ST_MakePoint(
              ${param(query.longitude, { codecId: 'pg/float8@1' })},
              ${param(query.latitude, { codecId: 'pg/float8@1' })}
            ),
            4326
          )::geography
        ) AS distance_meters
      FROM "incidents"
      WHERE deleted_at IS NULL
        AND geog IS NOT NULL
        AND (${param(scope.organizationId, { codecId: 'pg/uuid@1' })}::uuid IS NULL OR organization_id = ${param(scope.organizationId, { codecId: 'pg/uuid@1' })})
        AND (${param(scope.regionId, { codecId: 'pg/uuid@1' })}::uuid IS NULL OR region_id = ${param(scope.regionId, { codecId: 'pg/uuid@1' })})
        AND ST_DWithin(
          geog,
          ST_SetSRID(
            ST_MakePoint(
              ${param(query.longitude, { codecId: 'pg/float8@1' })},
              ${param(query.latitude, { codecId: 'pg/float8@1' })}
            ),
            4326
          )::geography,
          ${param(radiusMeters, { codecId: 'pg/float8@1' })}
        )
      ORDER BY distance_meters ASC
      LIMIT ${param(limit, { codecId: 'pg/int4@1' })}
    `
      .returnsRow(NEARBY_INCIDENT_ROW_SPEC)
      .build();

    return [
      ...(await this.databaseService.client.query(plan)),
    ] as unknown as NearbyIncidentRecord[];
  }

  async findOne(
    id: string,
    actor: AuthenticatedUser,
  ): Promise<IncidentRecord> {
    const incident = await this.findRawById(id);
    if (!incident) {
      throw new NotFoundException('Incident not found');
    }
    this.assertIncidentAccess(actor, incident);
    return incident;
  }

  async findHistory(
    id: string,
    actor: AuthenticatedUser,
  ): Promise<IncidentHistoryRecord[]> {
    const incident = await this.findRawById(id);
    if (!incident) {
      throw new NotFoundException('Incident not found');
    }
    this.assertIncidentAccess(actor, incident);

    const plan = this.databaseService.client.raw.sql`
      SELECT id, incident_id, from_status, to_status, actor_id, note, created_at
      FROM "incident_history"
      WHERE incident_id = ${param(id, { codecId: 'pg/uuid@1' })}
      ORDER BY created_at ASC
    `
      .returnsRow(INCIDENT_HISTORY_ROW_SPEC)
      .build();

    return [
      ...(await this.databaseService.client.query(plan)),
    ] as unknown as IncidentHistoryRecord[];
  }

  async update(
    id: string,
    dto: UpdateIncidentDto,
    actor: AuthenticatedUser,
  ): Promise<IncidentRecord> {
    return this.databaseService.transaction(async (tx) => {
      const before = await this.findRawById(id, tx);
      if (!before) {
        throw new NotFoundException('Incident not found');
      }
      this.assertIncidentAccess(actor, before);

      if (before.status === 'CLOSED') {
        throw new BadRequestException('Closed incidents cannot be modified');
      }

      if (dto.regionId !== undefined) {
        this.assertRegionWriteScope(actor, dto.regionId);
        await this.assertRegionExists(dto.regionId, tx);
      }

      const updatePlan = tx.raw.sql`
        UPDATE "incidents"
        SET
          title = COALESCE(${param(dto.title !== undefined ? dto.title.trim() : null, { codecId: 'pg/text@1' })}, title),
          description = COALESCE(${param(dto.description !== undefined ? dto.description.trim() : null, { codecId: 'pg/text@1' })}, description),
          category = COALESCE(${param(dto.category ?? null, { codecId: 'pg/text@1' })}, category),
          severity = COALESCE(${param(dto.severity ?? null, { codecId: 'pg/text@1' })}, severity),
          location_name = COALESCE(${param(dto.locationName !== undefined ? dto.locationName.trim() : null, { codecId: 'pg/text@1' })}, location_name),
          region_id = COALESCE(${param(dto.regionId ?? null, { codecId: 'pg/uuid@1' })}, region_id),
          latitude = COALESCE(${param(dto.latitude ?? null, { codecId: 'pg/float8@1' })}, latitude),
          longitude = COALESCE(${param(dto.longitude ?? null, { codecId: 'pg/float8@1' })}, longitude),
          affected_population = COALESCE(${param(dto.affectedPopulation ?? null, { codecId: 'pg/int4@1' })}, affected_population),
          updated_at = NOW()
        WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
          AND deleted_at IS NULL
        RETURNING
          id, title, description, category, severity, status,
          location_name, region_id,
          latitude::float8 AS latitude,
          longitude::float8 AS longitude,
          affected_population, created_by_id, organization_id,
          reported_at, deleted_at, created_at, updated_at
      `
        .returnsRow(INCIDENT_ROW_SPEC)
        .build();

      const rows = await tx.query(updatePlan);
      const updated = rows[0] as unknown as IncidentRecord | undefined;
      if (!updated) {
        throw new NotFoundException('Incident not found');
      }

      await this.auditLogsService.logAppend(
        {
          actorId: actor.id,
          action: 'INCIDENT_UPDATE',
          entityType: 'Incident',
          entityId: id,
          organizationId: before.organization_id,
          beforeState: {
            title: before.title,
            category: before.category,
            severity: before.severity,
            location_name: before.location_name,
            region_id: before.region_id,
            affected_population: before.affected_population,
          },
          afterState: {
            title: updated.title,
            category: updated.category,
            severity: updated.severity,
            location_name: updated.location_name,
            region_id: updated.region_id,
            affected_population: updated.affected_population,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async updateStatus(
    id: string,
    dto: UpdateIncidentStatusDto,
    actor: AuthenticatedUser,
  ): Promise<IncidentRecord> {
    return this.databaseService.transaction(async (tx) => {
      const before = await this.findRawById(id, tx);
      if (!before) {
        throw new NotFoundException('Incident not found');
      }
      this.assertIncidentAccess(actor, before);

      const allowedNext = INCIDENT_STATUS_TRANSITIONS[before.status];
      if (!allowedNext.includes(dto.status)) {
        throw new BadRequestException(
          `Invalid incident status transition from ${before.status} to ${dto.status}`,
        );
      }

      const updatePlan = tx.raw.sql`
        UPDATE "incidents"
        SET status = ${param(dto.status, { codecId: 'pg/text@1' })},
            updated_at = NOW()
        WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
          AND deleted_at IS NULL
        RETURNING
          id, title, description, category, severity, status,
          location_name, region_id,
          latitude::float8 AS latitude,
          longitude::float8 AS longitude,
          affected_population, created_by_id, organization_id,
          reported_at, deleted_at, created_at, updated_at
      `
        .returnsRow(INCIDENT_ROW_SPEC)
        .build();

      const rows = await tx.query(updatePlan);
      const updated = rows[0] as unknown as IncidentRecord | undefined;
      if (!updated) {
        throw new NotFoundException('Incident not found');
      }

      await this.appendHistory(
        {
          incidentId: id,
          fromStatus: before.status,
          toStatus: dto.status,
          actorId: actor.id,
          note: dto.note?.trim() ?? null,
        },
        tx,
      );

      await this.auditLogsService.logAppend(
        {
          actorId: actor.id,
          action: 'INCIDENT_STATUS_CHANGE',
          entityType: 'Incident',
          entityId: id,
          organizationId: before.organization_id,
          beforeState: { status: before.status },
          afterState: { status: dto.status, note: dto.note?.trim() ?? null },
        },
        tx,
      );

      return updated;
    });
  }

  async softDelete(id: string, actor: AuthenticatedUser): Promise<IncidentRecord> {
    return this.databaseService.transaction(async (tx) => {
      const before = await this.findRawById(id, tx);
      if (!before) {
        throw new NotFoundException('Incident not found');
      }
      this.assertIncidentAccess(actor, before);

      const deletePlan = tx.raw.sql`
        UPDATE "incidents"
        SET deleted_at = NOW(),
            updated_at = NOW()
        WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
          AND deleted_at IS NULL
        RETURNING
          id, title, description, category, severity, status,
          location_name, region_id,
          latitude::float8 AS latitude,
          longitude::float8 AS longitude,
          affected_population, created_by_id, organization_id,
          reported_at, deleted_at, created_at, updated_at
      `
        .returnsRow(INCIDENT_ROW_SPEC)
        .build();

      const rows = await tx.query(deletePlan);
      const deleted = rows[0] as unknown as IncidentRecord | undefined;
      if (!deleted) {
        throw new NotFoundException('Incident not found');
      }

      await this.auditLogsService.logAppend(
        {
          actorId: actor.id,
          action: 'INCIDENT_SOFT_DELETE',
          entityType: 'Incident',
          entityId: id,
          organizationId: before.organization_id,
          beforeState: { deleted_at: null, status: before.status },
          afterState: { deleted_at: deleted.deleted_at },
        },
        tx,
      );

      return deleted;
    });
  }

  private async findRawById(
    id: string,
    executor: SqlExecutor = this.databaseService.client,
  ): Promise<IncidentRecord | null> {
    const plan = executor.raw.sql`
      SELECT
        id, title, description, category, severity, status,
        location_name, region_id,
        latitude::float8 AS latitude,
        longitude::float8 AS longitude,
        affected_population, created_by_id, organization_id,
        reported_at, deleted_at, created_at, updated_at
      FROM "incidents"
      WHERE id = ${param(id, { codecId: 'pg/uuid@1' })}
        AND deleted_at IS NULL
    `
      .returnsRow(INCIDENT_ROW_SPEC)
      .build();

    const rows = await executor.query(plan);
    return (rows[0] as unknown as IncidentRecord | undefined) ?? null;
  }

  private async appendHistory(
    input: {
      incidentId: string;
      fromStatus: IncidentStatus | null;
      toStatus: IncidentStatus;
      actorId: string;
      note: string | null;
    },
    executor: SqlExecutor,
  ): Promise<void> {
    const id = randomUUID();
    const plan = executor.raw.sql`
      INSERT INTO "incident_history" (
        id,
        incident_id,
        from_status,
        to_status,
        actor_id,
        note
      )
      VALUES (
        ${param(id, { codecId: 'pg/uuid@1' })},
        ${param(input.incidentId, { codecId: 'pg/uuid@1' })},
        ${param(input.fromStatus, { codecId: 'pg/text@1' })},
        ${param(input.toStatus, { codecId: 'pg/text@1' })},
        ${param(input.actorId, { codecId: 'pg/uuid@1' })},
        ${param(input.note, { codecId: 'pg/text@1' })}
      )
    `
      .affectedCount()
      .build();

    await executor.query(plan);
  }

  private async assertOrganizationActive(
    organizationId: string,
    executor: SqlExecutor,
  ): Promise<void> {
    const plan = executor.raw.sql`
      SELECT id, is_active
      FROM "organizations"
      WHERE id = ${param(organizationId, { codecId: 'pg/uuid@1' })}
    `
      .returnsRow({ id: 'pg/uuid@1', is_active: 'pg/bool@1' })
      .build();

    const rows = await executor.query(plan);
    const org = rows[0];
    if (!org) {
      throw new NotFoundException('Organization not found');
    }
    if (!org.is_active) {
      throw new ForbiddenException('Organization is not active');
    }
  }

  private async assertRegionExists(
    regionId: string,
    executor: SqlExecutor,
  ): Promise<void> {
    const plan = executor.raw.sql`
      SELECT id
      FROM "regions"
      WHERE id = ${param(regionId, { codecId: 'pg/uuid@1' })}
    `
      .returnsRow({ id: 'pg/uuid@1' })
      .build();

    const rows = await executor.query(plan);
    if (rows.length === 0) {
      throw new BadRequestException('Referenced region does not exist');
    }
  }

  private resolveWriteOrganizationId(
    actor: AuthenticatedUser,
    requestedOrganizationId?: string,
  ): string {
    if (actor.global_role === 'SYSTEM_ADMIN') {
      if (!requestedOrganizationId) {
        throw new BadRequestException(
          'organizationId (body or x-organization-id header) is required for SYSTEM_ADMIN',
        );
      }
      return requestedOrganizationId;
    }

    const membership = actor.activeMembership;
    if (!membership || membership.status !== 'ACTIVE') {
      throw new ForbiddenException(
        'Active organization membership is required',
      );
    }

    if (
      requestedOrganizationId &&
      requestedOrganizationId !== membership.organization_id
    ) {
      throw new ForbiddenException(
        'Cannot create an incident for another organization',
      );
    }

    return membership.organization_id;
  }

  private assertRegionWriteScope(
    actor: AuthenticatedUser,
    regionId: string,
  ): void {
    if (actor.global_role === 'SYSTEM_ADMIN') {
      return;
    }

    const membership = actor.activeMembership;
    if (!membership) {
      throw new ForbiddenException('Active organization membership is required');
    }

    if (
      membership.scope_type === 'REGIONAL' &&
      membership.scope_region_id !== regionId
    ) {
      throw new ForbiddenException(
        'Regional coordinator cannot manage incidents outside their assigned region',
      );
    }
  }

  private resolveReadScope(
    actor: AuthenticatedUser,
    requestedOrganizationId?: string,
    requestedRegionId?: string,
  ): { organizationId: string | null; regionId: string | null } {
    if (actor.global_role === 'SYSTEM_ADMIN') {
      return {
        organizationId: requestedOrganizationId ?? null,
        regionId: requestedRegionId ?? null,
      };
    }

    const membership = actor.activeMembership;
    if (!membership || membership.status !== 'ACTIVE') {
      throw new ForbiddenException(
        'Active organization membership is required',
      );
    }

    if (
      requestedOrganizationId &&
      requestedOrganizationId !== membership.organization_id
    ) {
      throw new ForbiddenException(
        'Cannot query incidents for another organization',
      );
    }

    if (membership.scope_type === 'REGIONAL') {
      if (
        requestedRegionId &&
        requestedRegionId !== membership.scope_region_id
      ) {
        throw new ForbiddenException(
          'Regional coordinator cannot query incidents outside their assigned region',
        );
      }
      return {
        organizationId: membership.organization_id,
        regionId: membership.scope_region_id,
      };
    }

    return {
      organizationId: membership.organization_id,
      regionId: requestedRegionId ?? null,
    };
  }

  private assertIncidentAccess(
    actor: AuthenticatedUser,
    incident: IncidentRecord,
  ): void {
    if (actor.global_role === 'SYSTEM_ADMIN') {
      return;
    }

    const membership = actor.activeMembership;
    if (!membership || membership.status !== 'ACTIVE') {
      throw new ForbiddenException('Active organization membership is required');
    }

    if (incident.organization_id !== membership.organization_id) {
      throw new ForbiddenException(
        'Access denied: incident belongs to another organization',
      );
    }

    if (
      membership.scope_type === 'REGIONAL' &&
      incident.region_id !== membership.scope_region_id
    ) {
      throw new ForbiddenException(
        'Access denied: incident is outside your assigned region scope',
      );
    }
  }

  private buildPaginatedListQuery(
    scope: { organizationId: string | null; regionId: string | null },
    query: QueryIncidentsDto,
    searchPattern: string | null,
    sortColumn: string,
    sortDir: 'ASC' | 'DESC',
    limit: number,
    offset: number,
  ) {
    const orgId = param(scope.organizationId, { codecId: 'pg/uuid@1' });
    const regId = param(scope.regionId, { codecId: 'pg/uuid@1' });
    const status = param(query.status ?? null, { codecId: 'pg/text@1' });
    const category = param(query.category ?? null, { codecId: 'pg/text@1' });
    const severity = param(query.severity ?? null, { codecId: 'pg/text@1' });
    const search = param(searchPattern, { codecId: 'pg/text@1' });
    const limitParam = param(limit, { codecId: 'pg/int4@1' });
    const offsetParam = param(offset, { codecId: 'pg/int4@1' });

    const sortKey = param(`${sortColumn}_${sortDir}`, { codecId: 'pg/text@1' });

    return this.databaseService.client.raw.sql`
      SELECT
        id, title, description, category, severity, status,
        location_name, region_id,
        latitude::float8 AS latitude,
        longitude::float8 AS longitude,
        affected_population, created_by_id, organization_id,
        reported_at, deleted_at, created_at, updated_at
      FROM "incidents"
      WHERE deleted_at IS NULL
        AND (${orgId}::uuid IS NULL OR organization_id = ${orgId})
        AND (${regId}::uuid IS NULL OR region_id = ${regId})
        AND (${status}::text IS NULL OR status = ${status})
        AND (${category}::text IS NULL OR category = ${category})
        AND (${severity}::text IS NULL OR severity = ${severity})
        AND (
          ${search}::text IS NULL
          OR title ILIKE ${search}
          OR description ILIKE ${search}
          OR location_name ILIKE ${search}
        )
      ORDER BY
        CASE WHEN ${sortKey} = 'title_ASC' THEN title END ASC,
        CASE WHEN ${sortKey} = 'title_DESC' THEN title END DESC,
        CASE WHEN ${sortKey} = 'severity_ASC' THEN severity END ASC,
        CASE WHEN ${sortKey} = 'severity_DESC' THEN severity END DESC,
        CASE WHEN ${sortKey} = 'status_ASC' THEN status END ASC,
        CASE WHEN ${sortKey} = 'status_DESC' THEN status END DESC,
        CASE WHEN ${sortKey} = 'affected_population_ASC' THEN affected_population END ASC,
        CASE WHEN ${sortKey} = 'affected_population_DESC' THEN affected_population END DESC,
        CASE WHEN ${sortKey} = 'created_at_ASC' THEN created_at END ASC,
        CASE WHEN ${sortKey} = 'created_at_DESC' THEN created_at END DESC,
        CASE WHEN ${sortKey} = 'updated_at_ASC' THEN updated_at END ASC,
        CASE WHEN ${sortKey} = 'updated_at_DESC' THEN updated_at END DESC,
        CASE WHEN ${sortKey} = 'reported_at_ASC' THEN reported_at END ASC,
        reported_at DESC
      LIMIT ${limitParam}
      OFFSET ${offsetParam}
    `
      .returnsRow(INCIDENT_ROW_SPEC)
      .build();
  }
}
