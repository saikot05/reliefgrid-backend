import { Module } from '@nestjs/common';
import { RefreshTokenSessionsController } from './refresh-token-sessions.controller.js';
import { RefreshTokenSessionsService } from './refresh-token-sessions.service.js';

@Module({
  controllers: [RefreshTokenSessionsController],
  providers: [RefreshTokenSessionsService],
  exports: [RefreshTokenSessionsService],
})
export class RefreshTokenSessionsModule {}
