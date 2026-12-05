import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  INCIDENT_CATEGORIES,
  INCIDENT_SORT_FIELDS,
  INCIDENT_STATUSES,
  SEVERITY_LEVELS,
  type IncidentCategory,
  type IncidentSortField,
  type IncidentStatus,
  type SeverityLevel,
} from '../incidents.constants.js';

export class CreateIncidentDto {
  @ApiProperty({ example: 'Flash flood in Sylhet Sadar' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @ApiProperty({
    example: 'Severe waterlogging affecting 12 wards after heavy rainfall.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  description!: string;

  @ApiProperty({ enum: INCIDENT_CATEGORIES, example: 'FLOOD' })
  @IsIn(INCIDENT_CATEGORIES)
  category!: IncidentCategory;

  @ApiProperty({ enum: SEVERITY_LEVELS, example: 'HIGH' })
  @IsIn(SEVERITY_LEVELS)
  severity!: SeverityLevel;

  @ApiProperty({ example: 'Sylhet Sadar, Ward 4' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  locationName!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  regionId!: string;

  @ApiProperty({ example: 24.8949, minimum: -90, maximum: 90 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: 91.8687, minimum: -180, maximum: 180 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiPropertyOptional({ example: 1500, minimum: 0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  affectedPopulation?: number;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Target organization ID (required for SYSTEM_ADMIN if x-organization-id header is omitted; validated against active membership for coordinators).',
  })
  @IsOptional()
  @IsUUID()
  organizationId?: string;
}

export class UpdateIncidentDto {
  @ApiPropertyOptional({ example: 'Flash flood in Sylhet Sadar (Updated)' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ enum: INCIDENT_CATEGORIES })
  @IsOptional()
  @IsIn(INCIDENT_CATEGORIES)
  category?: IncidentCategory;

  @ApiPropertyOptional({ enum: SEVERITY_LEVELS })
  @IsOptional()
  @IsIn(SEVERITY_LEVELS)
  severity?: SeverityLevel;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  locationName?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  regionId?: string;

  @ApiPropertyOptional({ minimum: -90, maximum: 90 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ minimum: -180, maximum: 180 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  affectedPopulation?: number;
}

export class UpdateIncidentStatusDto {
  @ApiProperty({ enum: INCIDENT_STATUSES, example: 'VERIFIED' })
  @IsIn(INCIDENT_STATUSES)
  status!: IncidentStatus;

  @ApiPropertyOptional({
    example: 'Verified by regional field coordinator on site.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class QueryIncidentsDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ description: 'Search title, description, or location' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({ enum: INCIDENT_STATUSES })
  @IsOptional()
  @IsIn(INCIDENT_STATUSES)
  status?: IncidentStatus;

  @ApiPropertyOptional({ enum: INCIDENT_CATEGORIES })
  @IsOptional()
  @IsIn(INCIDENT_CATEGORIES)
  category?: IncidentCategory;

  @ApiPropertyOptional({ enum: SEVERITY_LEVELS })
  @IsOptional()
  @IsIn(SEVERITY_LEVELS)
  severity?: SeverityLevel;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  regionId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filter by organization (SYSTEM_ADMIN only)',
  })
  @IsOptional()
  @IsUUID()
  organizationId?: string;

  @ApiPropertyOptional({ enum: INCIDENT_SORT_FIELDS, default: 'reportedAt' })
  @IsOptional()
  @IsIn(INCIDENT_SORT_FIELDS)
  sortBy?: IncidentSortField = 'reportedAt';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'desc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'desc';
}

export class NearbyIncidentsDto {
  @ApiProperty({ example: 24.8949, minimum: -90, maximum: 90 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude!: number;

  @ApiProperty({ example: 91.8687, minimum: -180, maximum: 180 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude!: number;

  @ApiPropertyOptional({ default: 50, minimum: 0.1, maximum: 500 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  @Max(500)
  radiusKm?: number = 50;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  organizationId?: string;
}
