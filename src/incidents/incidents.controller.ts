import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { GetUser, type AuthenticatedUser } from '../auth/get-user.decorator.js';
import { OrgRoles, Roles } from '../auth/roles.decorator.js';
import {
  CreateIncidentDto,
  NearbyIncidentsDto,
  QueryIncidentsDto,
  UpdateIncidentDto,
  UpdateIncidentStatusDto,
} from './dto/incident.dto.js';
import { IncidentsService } from './incidents.service.js';

@ApiTags('incidents')
@ApiBearerAuth()
@ApiHeader({
  name: 'x-organization-id',
  required: false,
  description:
    'Active organization UUID (required for EMERGENCY_COORDINATOR; optional for SYSTEM_ADMIN)',
})
@Controller('incidents')
export class IncidentsController {
  constructor(private readonly incidentsService: IncidentsService) {}

  @Post()
  @OrgRoles('EMERGENCY_COORDINATOR')
  @ApiOperation({
    summary:
      'Report/create a new incident (SYSTEM_ADMIN or active EMERGENCY_COORDINATOR)',
  })
  @ApiResponse({ status: 201, description: 'Incident created with REPORTED status' })
  @ApiResponse({ status: 400, description: 'Validation error or invalid region' })
  @ApiResponse({ status: 403, description: 'Insufficient organization or region scope' })
  async create(
    @Body() dto: CreateIncidentDto,
    @GetUser() actor: AuthenticatedUser,
    @Headers('x-organization-id') headerOrgId?: string,
  ) {
    return this.incidentsService.create(dto, actor, headerOrgId?.trim());
  }

  @Get()
  @OrgRoles('EMERGENCY_COORDINATOR')
  @ApiOperation({
    summary:
      'List incidents with filtering, search, sorting, and pagination (scoped by role/org/region)',
  })
  @ApiResponse({ status: 200, description: 'Paginated list of incidents' })
  async findAll(
    @Query() query: QueryIncidentsDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    return this.incidentsService.findAll(query, actor);
  }

  @Get('nearby')
  @OrgRoles('EMERGENCY_COORDINATOR')
  @ApiOperation({
    summary:
      'Find nearby incidents within radiusKm using PostGIS geography index',
  })
  @ApiResponse({ status: 200, description: 'Nearby incidents ordered by distance' })
  async findNearby(
    @Query() query: NearbyIncidentsDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    return this.incidentsService.findNearby(query, actor);
  }

  @Get(':id')
  @OrgRoles('EMERGENCY_COORDINATOR')
  @ApiOperation({
    summary: 'Get incident details by ID (scoped by role/org/region)',
  })
  @ApiResponse({ status: 200, description: 'Incident details' })
  @ApiResponse({ status: 404, description: 'Incident not found' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    return this.incidentsService.findOne(id, actor);
  }

  @Get(':id/history')
  @OrgRoles('EMERGENCY_COORDINATOR')
  @ApiOperation({
    summary: 'Get append-only status transition history for an incident',
  })
  @ApiResponse({ status: 200, description: 'Chronological incident history' })
  async findHistory(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    return this.incidentsService.findHistory(id, actor);
  }

  @Patch(':id')
  @OrgRoles('EMERGENCY_COORDINATOR')
  @ApiOperation({
    summary:
      'Update incident metadata (does not modify status; CLOSED incidents are immutable)',
  })
  @ApiResponse({ status: 200, description: 'Updated incident' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIncidentDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    return this.incidentsService.update(id, dto, actor);
  }

  @Patch(':id/status')
  @OrgRoles('EMERGENCY_COORDINATOR')
  @ApiOperation({
    summary:
      'Transition incident status (REPORTED -> VERIFIED -> ACTIVE -> RESOLVED -> CLOSED)',
  })
  @ApiResponse({ status: 200, description: 'Incident status updated and recorded in history' })
  @ApiResponse({ status: 400, description: 'Invalid status transition' })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateIncidentStatusDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    return this.incidentsService.updateStatus(id, dto, actor);
  }

  @Delete(':id')
  @Roles('SYSTEM_ADMIN')
  @ApiOperation({
    summary: 'Soft-delete an incident via deletedAt (SYSTEM_ADMIN only)',
  })
  @ApiResponse({ status: 200, description: 'Incident soft-deleted' })
  async softDelete(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    return this.incidentsService.softDelete(id, actor);
  }
}
