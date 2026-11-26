import {
  Body,
  ConflictException,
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
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { GetUser, type AuthenticatedUser } from '../auth/get-user.decorator.js';
import { Roles } from '../auth/roles.decorator.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import {
  OrganizationsService,
  type OrganizationType,
} from './organizations.service.js';

const ORG_TYPES: readonly OrganizationType[] = [
  'GOVERNMENT',
  'NGO',
  'UN_AGENCY',
  'COMMUNITY',
];

export class CreateOrganizationDto {
  @ApiProperty({ example: 'Bangladesh Red Crescent Society' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name!: string;

  @ApiProperty({ example: 'brcs' })
  @IsString()
  @Matches(/^[a-z0-9-]+$/, {
    message: 'slug must contain lowercase letters, numbers, and hyphens only',
  })
  @MaxLength(80)
  slug!: string;

  @ApiProperty({ enum: ORG_TYPES })
  @IsIn(ORG_TYPES)
  type!: OrganizationType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  regionId?: string | null;
}

export class UpdateOrganizationDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  name?: string;

  @IsOptional()
  @IsIn(ORG_TYPES)
  type?: OrganizationType;

  @IsOptional()
  @IsUUID()
  regionId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

@ApiTags('organizations')
@ApiBearerAuth()
@Controller('organizations')
export class OrganizationsController {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly membershipsService: MembershipsService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  @Post()
  @Roles('SYSTEM_ADMIN')
  @ApiOperation({ summary: 'Create a relief organization (SYSTEM_ADMIN only)' })
  async create(
    @Body() dto: CreateOrganizationDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    const existing = await this.organizationsService.findBySlug(dto.slug);
    if (existing) {
      throw new ConflictException('Organization slug already exists');
    }

    const org = await this.organizationsService.create(dto);
    await this.auditLogsService.logAppend({
      actorId: actor.id,
      action: 'ORG_CREATE',
      entityType: 'Organization',
      entityId: org.id,
      organizationId: org.id,
      afterState: { name: org.name, slug: org.slug, type: org.type },
    });
    return org;
  }

  @Get()
  @Roles('SYSTEM_ADMIN')
  @ApiOperation({ summary: 'List all organizations (SYSTEM_ADMIN only)' })
  async findAll() {
    return this.organizationsService.findAll();
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get organization details (SYSTEM_ADMIN or active org member)',
  })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    if (actor.global_role !== 'SYSTEM_ADMIN') {
      const memberships =
        await this.membershipsService.findActiveByUserAndOrganization(
          actor.id,
          id,
        );
      if (memberships.length === 0) {
        throw new ForbiddenException(
          'Access denied: not an active member of this organization',
        );
      }
    }

    const org = await this.organizationsService.findOne(id);
    if (!org) {
      throw new NotFoundException('Organization not found');
    }
    return org;
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Update organization profile (SYSTEM_ADMIN or RELIEF_ORGANIZATION member)',
  })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrganizationDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    if (actor.global_role !== 'SYSTEM_ADMIN') {
      const memberships =
        await this.membershipsService.findActiveByUserAndOrganization(
          actor.id,
          id,
        );
      const isReliefOrg = memberships.some(
        (m) => m.role === 'RELIEF_ORGANIZATION',
      );
      if (!isReliefOrg) {
        throw new ForbiddenException(
          'Only SYSTEM_ADMIN or RELIEF_ORGANIZATION members can update this organization',
        );
      }
      if (dto.isActive !== undefined) {
        throw new ForbiddenException(
          'Only SYSTEM_ADMIN can change organization active status',
        );
      }
    }

    const before = await this.organizationsService.findOne(id);
    if (!before) {
      throw new NotFoundException('Organization not found');
    }

    const updated = await this.organizationsService.update(id, dto);
    await this.auditLogsService.logAppend({
      actorId: actor.id,
      action: 'ORG_UPDATE',
      entityType: 'Organization',
      entityId: id,
      organizationId: id,
      beforeState: { name: before.name, type: before.type, is_active: before.is_active },
      afterState: updated
        ? { name: updated.name, type: updated.type, is_active: updated.is_active }
        : null,
    });
    return updated;
  }
}
