import {
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GetUser, type AuthenticatedUser } from '../auth/get-user.decorator.js';
import { Roles } from '../auth/roles.decorator.js';
import { OrganizationAccessService } from '../organization-access/organization-access.service.js';
import { AuditLogsService } from './audit-logs.service.js';

@ApiTags('audit-logs')
@ApiBearerAuth()
@Controller('audit-logs')
export class AuditLogsController {
  constructor(
    private readonly auditLogsService: AuditLogsService,
    private readonly organizationAccessService: OrganizationAccessService,
  ) {}

  @Get()
  @Roles('SYSTEM_ADMIN')
  @ApiOperation({ summary: 'List platform audit logs (SYSTEM_ADMIN only)' })
  async findAll(
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const parsedLimit = Math.min(Math.max(Number(limit ?? 50) || 50, 1), 200);
    const parsedOffset = Math.max(Number(offset ?? 0) || 0, 0);
    return this.auditLogsService.findAll(parsedLimit, parsedOffset);
  }

  @Get('me')
  @ApiOperation({ summary: 'List audit logs for the current user actions' })
  async findMine(@GetUser() actor: AuthenticatedUser) {
    return this.auditLogsService.findByActor(actor.id);
  }

  @Get('organization/:organizationId')
  @ApiOperation({
    summary:
      'List audit logs for an organization (SYSTEM_ADMIN or active org member)',
  })
  async findByOrganization(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    if (actor.global_role !== 'SYSTEM_ADMIN') {
      const memberships =
        await this.organizationAccessService.findActiveByUserAndOrganization(
          actor.id,
          organizationId,
        );
      if (memberships.length === 0) {
        throw new ForbiddenException(
          'Access denied: not an active member of this organization',
        );
      }
    }
    return this.auditLogsService.findByOrganization(organizationId);
  }
}
