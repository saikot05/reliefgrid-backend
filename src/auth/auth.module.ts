import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, type JwtSignOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import type { AppConfig } from '../config/configuration.js';
import { AuditLogsModule } from '../audit-logs/audit-logs.module.js';
import { MembershipsModule } from '../memberships/memberships.module.js';
import { RefreshTokenSessionsModule } from '../refresh-token-sessions/refresh-token-sessions.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './jwt.strategy.js';
import { LocalStrategy } from './local.strategy.js';
import { RateLimitGuard } from './rate-limit.guard.js';
import { RolesGuard } from './roles.guard.js';

@Module({
  imports: [
    ConfigModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService<AppConfig, true>) => {
        const jwtConfig = configService.get('jwt', { infer: true });
        return {
          secret: jwtConfig.secret,
          signOptions: {
            expiresIn: jwtConfig.expiresIn as JwtSignOptions['expiresIn'],
          },
        };
      },
      inject: [ConfigService],
    }),
    UsersModule,
    MembershipsModule,
    RefreshTokenSessionsModule,
    AuditLogsModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    LocalStrategy,
    JwtStrategy,
    AuthGuard,
    RolesGuard,
    RateLimitGuard,
  ],
  exports: [AuthService, AuthGuard, RolesGuard, PassportModule],
})
export class AuthModule {}
