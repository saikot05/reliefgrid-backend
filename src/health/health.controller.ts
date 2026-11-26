import { Controller, Get, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/roles.decorator.js';
import { HealthService, HealthStatus } from './health.service.js';

@ApiTags('Health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Application health check' })
  @ApiResponse({
    status: 200,
    description: 'Returns service health including database and PostGIS status',
  })
  async getHealth(): Promise<HealthStatus> {
    return this.healthService.getHealth();
  }
}
