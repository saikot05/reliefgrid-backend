import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { compare, hash } from 'bcrypt';
import type { AppConfig } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import { AuditLogsService } from '../audit-logs/audit-logs.service.js';
import { RefreshTokenSessionsService } from '../refresh-token-sessions/refresh-token-sessions.service.js';
import { UsersService, type GlobalRole } from '../users/users.service.js';
import type { AuthenticatedUser } from './get-user.decorator.js';

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  user: AuthenticatedUser;
}

export interface RequestMetadata {
  userAgent?: string | null;
  ipAddress?: string | null;
}

function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function generateRawRefreshToken(): string {
  return randomBytes(48).toString('hex');
}

@Injectable()
export class AuthService {
  private readonly refreshExpiresDays: number;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly databaseService: DatabaseService,
    private readonly usersService: UsersService,
    private readonly sessionsService: RefreshTokenSessionsService,
    private readonly auditLogsService: AuditLogsService,
  ) {
    const jwtConfig = this.configService.get('jwt', { infer: true });
    this.refreshExpiresDays = jwtConfig.refreshExpiresDays;
  }

  async validateUser(
    email: string,
    password: string,
  ): Promise<AuthenticatedUser | null> {
    const user = await this.usersService.findByEmail(email);
    if (!user || !user.is_active) {
      return null;
    }

    const passwordMatch = await compare(password, user.password_hash);
    if (!passwordMatch) {
      return null;
    }

    return {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      phone: user.phone,
      global_role: user.global_role as GlobalRole,
      is_active: user.is_active,
    };
  }

  async register(
    input: {
      email: string;
      password: string;
      fullName: string;
      phone?: string;
    },
    meta: RequestMetadata = {},
  ): Promise<AuthTokensResponse> {
    const existing = await this.usersService.findByEmail(input.email);
    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const passwordHash = await hash(input.password, 10);
    const rawRefreshToken = generateRawRefreshToken();
    const tokenHash = hashToken(rawRefreshToken);
    const familyId = randomUUID();
    const expiresAt = this.computeRefreshExpiry();

    const createdUser = await this.databaseService.transaction(async (tx) => {
      // Self-registration always assigns globalRole 'USER' (never read from payload)
      const user = await this.usersService.create(
        {
          email: input.email,
          passwordHash,
          fullName: input.fullName,
          phone: input.phone ?? null,
          globalRole: 'USER',
        },
        tx,
      );

      await this.sessionsService.createSession(
        {
          userId: user.id,
          tokenHash,
          familyId,
          expiresAt,
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );

      await this.auditLogsService.logAppend(
        {
          actorId: user.id,
          action: 'AUTH_REGISTER',
          entityType: 'User',
          entityId: user.id,
          afterState: {
            email: user.email,
            global_role: user.global_role,
          },
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );

      return user;
    });

    const authUser: AuthenticatedUser = {
      id: createdUser.id,
      email: createdUser.email,
      full_name: createdUser.full_name,
      phone: createdUser.phone,
      global_role: createdUser.global_role as GlobalRole,
      is_active: createdUser.is_active,
    };

    return {
      accessToken: this.signAccessToken(authUser),
      refreshToken: rawRefreshToken,
      user: authUser,
    };
  }

  async login(
    user: AuthenticatedUser,
    meta: RequestMetadata = {},
  ): Promise<AuthTokensResponse> {
    const rawRefreshToken = generateRawRefreshToken();
    const tokenHash = hashToken(rawRefreshToken);
    const familyId = randomUUID();
    const expiresAt = this.computeRefreshExpiry();

    await this.databaseService.transaction(async (tx) => {
      await this.sessionsService.createSession(
        {
          userId: user.id,
          tokenHash,
          familyId,
          expiresAt,
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );

      await this.auditLogsService.logAppend(
        {
          actorId: user.id,
          action: 'AUTH_LOGIN',
          entityType: 'User',
          entityId: user.id,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );
    });

    return {
      accessToken: this.signAccessToken(user),
      refreshToken: rawRefreshToken,
      user,
    };
  }

  async refreshToken(
    rawToken: string,
    meta: RequestMetadata = {},
  ): Promise<AuthTokensResponse> {
    const tokenHash = hashToken(rawToken);
    const newRawRefreshToken = generateRawRefreshToken();
    const newTokenHash = hashToken(newRawRefreshToken);
    const newExpiresAt = this.computeRefreshExpiry();

    const authUser = await this.databaseService.transaction(async (tx) => {
      const existing = await this.sessionsService.findByTokenHash(
        tokenHash,
        tx,
      );
      if (!existing) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      // Reuse detection: if a previously rotated/revoked token is presented again,
      // revoke the entire token family immediately.
      if (existing.revoked_at !== null) {
        await this.sessionsService.revokeFamily(existing.family_id, tx);
        await this.auditLogsService.logAppend(
          {
            actorId: existing.user_id,
            action: 'AUTH_REFRESH_REUSE_DETECTED',
            entityType: 'RefreshTokenSession',
            entityId: existing.family_id,
            ipAddress: meta.ipAddress ?? null,
          },
          tx,
        );
        throw new UnauthorizedException(
          'Refresh token reuse detected; session family revoked',
        );
      }

      if (existing.expires_at.getTime() <= Date.now()) {
        await this.sessionsService.revokeById(existing.id, tx);
        throw new UnauthorizedException('Refresh token expired');
      }

      const user = await this.usersService.findOne(existing.user_id, tx);
      if (!user || !user.is_active) {
        await this.sessionsService.revokeFamily(existing.family_id, tx);
        throw new UnauthorizedException('User account is inactive');
      }

      await this.sessionsService.revokeById(existing.id, tx);
      await this.sessionsService.createSession(
        {
          userId: existing.user_id,
          tokenHash: newTokenHash,
          familyId: existing.family_id,
          expiresAt: newExpiresAt,
          userAgent: meta.userAgent ?? existing.user_agent,
          ipAddress: meta.ipAddress ?? existing.ip_address,
        },
        tx,
      );

      await this.auditLogsService.logAppend(
        {
          actorId: user.id,
          action: 'AUTH_REFRESH',
          entityType: 'RefreshTokenSession',
          entityId: existing.family_id,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );

      return {
        id: user.id,
        email: user.email,
        full_name: user.full_name,
        phone: user.phone,
        global_role: user.global_role as GlobalRole,
        is_active: user.is_active,
      };
    });

    return {
      accessToken: this.signAccessToken(authUser),
      refreshToken: newRawRefreshToken,
      user: authUser,
    };
  }

  async logout(
    userId: string,
    rawRefreshToken?: string,
    meta: RequestMetadata = {},
  ): Promise<{ revoked: boolean }> {
    await this.databaseService.transaction(async (tx) => {
      if (rawRefreshToken) {
        const tokenHash = hashToken(rawRefreshToken);
        const session = await this.sessionsService.findByTokenHash(
          tokenHash,
          tx,
        );
        if (session && session.user_id === userId) {
          await this.sessionsService.revokeById(session.id, tx);
        }
      } else {
        await this.sessionsService.revokeAllByUser(userId, tx);
      }

      await this.auditLogsService.logAppend(
        {
          actorId: userId,
          action: 'AUTH_LOGOUT',
          entityType: 'User',
          entityId: userId,
          ipAddress: meta.ipAddress ?? null,
        },
        tx,
      );
    });

    return { revoked: true };
  }

  private signAccessToken(user: AuthenticatedUser): string {
    return this.jwtService.sign({
      sub: user.id,
      email: user.email,
      globalRole: user.global_role,
    });
  }

  private computeRefreshExpiry(): Date {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + this.refreshExpiresDays);
    return expiresAt;
  }
}
