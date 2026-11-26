import { Controller, Delete, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GetUser, type AuthenticatedUser } from '../auth/get-user.decorator.js';
import { RefreshTokenSessionsService } from './refresh-token-sessions.service.js';

@ApiTags('refresh-token-sessions')
@ApiBearerAuth()
@Controller('refresh-token-sessions')
export class RefreshTokenSessionsController {
  constructor(private readonly service: RefreshTokenSessionsService) {}

  @Get()
  @ApiOperation({ summary: 'List active refresh sessions for the current user' })
  async findMySessions(@GetUser() user: AuthenticatedUser) {
    const sessions = await this.service.findActiveByUser(user.id);
    return sessions.map(({ token_hash: _omitted, ...safeSession }) => safeSession);
  }

  @Delete()
  @ApiOperation({ summary: 'Revoke all active refresh sessions for the current user' })
  async revokeAllMySessions(@GetUser() user: AuthenticatedUser) {
    await this.service.revokeAllByUser(user.id);
    return { revoked: true };
  }
}
