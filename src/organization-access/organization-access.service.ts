import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { param } from '@prisma/orm-postgres/relational-core/expression';

/**
 * Service that provides organization‑access checks based on active memberships.
 * It queries the `memberships` table directly via DatabaseService, avoiding any
 * dependency on MembershipsService or AuditLogsService.
 */
@Injectable()
export class OrganizationAccessService {
  constructor(private readonly databaseService: DatabaseService) {}

  /**
   * Returns active membership records for a given user within an organization.
   * Mirrors the previous logic from MembershipAuthService.
   */
  async findActiveByUserAndOrganization(
    userId: string,
    organizationId: string,
  ): Promise<any[]> {
    const plan = this.databaseService.client.raw.sql`
      SELECT id, user_id, organization_id, role, status, scope_type, scope_region_id, created_at, updated_at
      FROM "memberships"
      WHERE user_id = ${param(userId, { codecId: 'pg/uuid@1' })}
        AND organization_id = ${param(organizationId, { codecId: 'pg/uuid@1' })}
        AND status = 'ACTIVE'
    `
      .returnsRow({
        id: 'pg/uuid@1',
        user_id: 'pg/uuid@1',
        organization_id: 'pg/uuid@1',
        role: 'pg/text@1',
        status: 'pg/text@1',
        scope_type: 'pg/text@1',
        scope_region_id: 'pg/uuid@1',
        created_at: 'pg/timestamptz-date@1',
        updated_at: 'pg/timestamptz-date@1',
      })
      .build();
    return await this.databaseService.client.query(plan);
  }
}
