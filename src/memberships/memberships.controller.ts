import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { GetUser, type AuthenticatedUser } from '../auth/get-user.decorator.js';
import { Roles } from '../auth/roles.decorator.js';
import {
  MembershipsService,
  type CoordinatorScopeType,
  type MembershipRole,
  type MembershipStatus,
} from './memberships.service.js';

const MEMBERSHIP_ROLES: readonly MembershipRole[] = [
  'EMERGENCY_COORDINATOR',
  'RELIEF_ORGANIZATION',
  'SHELTER_MANAGER',
  'VOLUNTEER',
];

const MEMBERSHIP_STATUSES: readonly MembershipStatus[] = [
  'ACTIVE',
  'INVITED',
  'SUSPENDED',
];

const SCOPE_TYPES: readonly CoordinatorScopeType[] = ['GLOBAL', 'REGIONAL'];

export class CreateMembershipDto {
  @ApiProperty()
  @IsUUID()
  userId!: string;

  @ApiProperty()
  @IsUUID()
  organizationId!: string;

  @ApiProperty({ enum: MEMBERSHIP_ROLES })
  @IsIn(MEMBERSHIP_ROLES)
  role!: MembershipRole;

  @ApiPropertyOptional({ enum: MEMBERSHIP_STATUSES })
  @IsOptional()
  @IsIn(MEMBERSHIP_STATUSES)
  status?: MembershipStatus;

  @ApiPropertyOptional({ enum: SCOPE_TYPES })
  @IsOptional()
  @IsIn(SCOPE_TYPES)
  scopeType?: CoordinatorScopeType | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  scopeRegionId?: string | null;
}

export class UpdateMembershipDto {
  @ApiPropertyOptional({ enum: MEMBERSHIP_STATUSES })
  @IsOptional()
  @IsIn(MEMBERSHIP_STATUSES)
  status?: MembershipStatus;

  @ApiPropertyOptional({ enum: SCOPE_TYPES })
  @IsOptional()
  @IsIn(SCOPE_TYPES)
  scopeType?: CoordinatorScopeType | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  scopeRegionId?: string | null;
}

@ApiTags('memberships')
@ApiBearerAuth()
@Controller('memberships')
export class MembershipsController {
  constructor(
    private readonly membershipsService: MembershipsService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  @Post()
  @Roles('SYSTEM_ADMIN')
  @ApiOperation({ summary: 'Assign a user membership (SYSTEM_ADMIN only)' })
  async create(
    @Body() dto: CreateMembershipDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    const membership = await this.membershipsService.create(dto);
    await this.auditLogsService.logAppend({
      actorId: actor.id,
      action: 'MEMBERSHIP_CREATE',
      entityType: 'Membership',
      entityId: membership.id,
      organizationId: membership.organization_id,
      afterState: {
        user_id: membership.user_id,
        role: membership.role,
        status: membership.status,
        scope_type: membership.scope_type,
      },
    });
    return membership;
  }

  @Patch(':id')
  @Roles('SYSTEM_ADMIN')
  @ApiOperation({ summary: 'Update membership status or scope (SYSTEM_ADMIN only)' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMembershipDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    const before = await this.membershipsService.findOne(id);
    if (!before) {
      throw new NotFoundException('Membership not found');
    }

    const updated = await this.membershipsService.update(id, dto);
    await this.auditLogsService.logAppend({
      actorId: actor.id,
      action: 'MEMBERSHIP_UPDATE',
      entityType: 'Membership',
      entityId: id,
      organizationId: before.organization_id,
      beforeState: { status: before.status, scope_type: before.scope_type },
      afterState: updated
        ? { status: updated.status, scope_type: updated.scope_type }
        : null,
    });
    return updated;
  }

  @Get('organization/:organizationId')
  @ApiOperation({
    summary: 'List memberships for an organization (SYSTEM_ADMIN or active org member)',
  })
  async findByOrganization(
    @Param('organizationId', ParseUUIDPipe) organizationId: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    if (actor.global_role !== 'SYSTEM_ADMIN') {
      const memberships =
        await this.membershipsService.findActiveByUserAndOrganization(
          actor.id,
          organizationId,
        );
      if (memberships.length === 0) {
        throw new ForbiddenException(
          'Access denied: not an active member of this organization',
        );
      }
    }
    return this.membershipsService.findByOrganization(organizationId);
  }

  @Get('user/:userId')
  @ApiOperation({ summary: 'List memberships for a user (self or SYSTEM_ADMIN)' })
  async findByUser(
    @Param('userId', ParseUUIDPipe) userId: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    if (actor.global_role !== 'SYSTEM_ADMIN' && actor.id !== userId) {
      throw new ForbiddenException('Cannot view another user memberships');
    }
    return this.membershipsService.findByUser(userId);
  }
}
