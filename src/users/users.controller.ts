import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { GetUser, type AuthenticatedUser } from '../auth/get-user.decorator.js';
import { Roles } from '../auth/roles.decorator.js';
import { UsersService } from './users.service.js';

export class UpdateUserDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  fullName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string | null;
}

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  @Get(':id')
  @ApiOperation({ summary: 'Get a user by ID (self or SYSTEM_ADMIN)' })
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    if (actor.global_role !== 'SYSTEM_ADMIN' && actor.id !== id) {
      throw new ForbiddenException('Cannot access another user profile');
    }

    const user = await this.usersService.findOne(id);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a user profile (self or SYSTEM_ADMIN)' })
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
    @GetUser() actor: AuthenticatedUser,
  ) {
    if (actor.global_role !== 'SYSTEM_ADMIN' && actor.id !== id) {
      throw new ForbiddenException('Cannot modify another user profile');
    }

    const before = await this.usersService.findOne(id);
    if (!before) {
      throw new NotFoundException('User not found');
    }

    const updated = await this.usersService.update(id, dto);
    await this.auditLogsService.logAppend({
      actorId: actor.id,
      action: 'USER_UPDATE',
      entityType: 'User',
      entityId: id,
      beforeState: { full_name: before.full_name, phone: before.phone },
      afterState: updated
        ? { full_name: updated.full_name, phone: updated.phone }
        : null,
    });
    return updated;
  }

  @Delete(':id')
  @Roles('SYSTEM_ADMIN')
  @ApiOperation({ summary: 'Deactivate a user account (SYSTEM_ADMIN only)' })
  async deactivate(
    @Param('id', ParseUUIDPipe) id: string,
    @GetUser() actor: AuthenticatedUser,
  ) {
    const updated = await this.usersService.remove(id);
    if (!updated) {
      throw new NotFoundException('User not found');
    }

    await this.auditLogsService.logAppend({
      actorId: actor.id,
      action: 'USER_DEACTIVATE',
      entityType: 'User',
      entityId: id,
      afterState: { is_active: false },
    });
    return updated;
  }
}
