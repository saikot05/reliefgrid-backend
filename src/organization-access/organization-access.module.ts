import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { OrganizationAccessService } from './organization-access.service.js';

@Module({
  imports: [DatabaseModule],
  providers: [OrganizationAccessService],
  exports: [OrganizationAccessService],
})
export class OrganizationAccessModule {}
