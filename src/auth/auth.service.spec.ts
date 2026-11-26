import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service.js';
import type { AppConfig } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import type { UsersService, PublicUser } from '../users/users.service.js';
import type {
  RefreshTokenSessionsService,
  RefreshTokenSessionRecord,
} from '../refresh-token-sessions/refresh-token-sessions.service.js';
import type { AuditLogsService } from '../audit-logs/audit-logs.service.js';

describe('AuthService', () => {
  let service: AuthService;
  let jwtService: { sign: jest.Mock };
  let configService: { get: jest.Mock };
  let databaseService: { transaction: jest.Mock };
  let usersService: { findByEmail: jest.Mock; findOne: jest.Mock; create: jest.Mock };
  let sessionsService: {
    createSession: jest.Mock;
    findByTokenHash: jest.Mock;
    revokeById: jest.Mock;
    revokeFamily: jest.Mock;
    revokeAllByUser: jest.Mock;
  };
  let auditLogsService: { logAppend: jest.Mock };

  const baseUser: PublicUser = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'volunteer@reliefgrid.org',
    full_name: 'Amina Rahman',
    phone: null,
    global_role: 'USER',
    is_active: true,
    created_at: new Date(),
    updated_at: new Date(),
  };

  beforeEach(() => {
    jwtService = { sign: jest.fn().mockReturnValue('signed.jwt.token') };
    configService = {
      get: jest.fn().mockReturnValue({
        secret: 'test-secret-at-least-32-characters-long',
        expiresIn: '15m',
        refreshExpiresDays: 30,
      }),
    };
    databaseService = {
      transaction: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({}),
      ),
    };
    usersService = {
      findByEmail: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
    };
    sessionsService = {
      createSession: jest.fn(),
      findByTokenHash: jest.fn(),
      revokeById: jest.fn(),
      revokeFamily: jest.fn(),
      revokeAllByUser: jest.fn(),
    };
    auditLogsService = { logAppend: jest.fn() };

    service = new AuthService(
      jwtService as unknown as JwtService,
      configService as unknown as ConfigService<AppConfig, true>,
      databaseService as unknown as DatabaseService,
      usersService as unknown as UsersService,
      sessionsService as unknown as RefreshTokenSessionsService,
      auditLogsService as unknown as AuditLogsService,
    );
  });

  it('registers a volunteer with USER role, hashed refresh token, and audit log', async () => {
    usersService.findByEmail.mockResolvedValueOnce(null);
    usersService.create.mockResolvedValueOnce(baseUser);

    const res = await service.register({
      email: 'volunteer@reliefgrid.org',
      password: 'StrongPassword123!',
      fullName: 'Amina Rahman',
    });

    expect(res.accessToken).toBe('signed.jwt.token');
    expect(res.refreshToken).toHaveLength(96);
    expect(usersService.create).toHaveBeenCalledWith(
      expect.objectContaining({ globalRole: 'USER' }),
      expect.anything(),
    );
    expect(sessionsService.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: baseUser.id,
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
      expect.anything(),
    );
    expect(auditLogsService.logAppend).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_REGISTER', actorId: baseUser.id }),
      expect.anything(),
    );
  });

  it('throws ConflictException when registering an existing email', async () => {
    usersService.findByEmail.mockResolvedValueOnce(baseUser);

    await expect(
      service.register({
        email: 'volunteer@reliefgrid.org',
        password: 'StrongPassword123!',
        fullName: 'Amina Rahman',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('rotates refresh token and keeps same family_id', async () => {
    const activeSession: RefreshTokenSessionRecord = {
      id: '22222222-2222-4222-8222-222222222222',
      user_id: baseUser.id,
      token_hash: 'hash',
      family_id: '33333333-3333-4333-8333-333333333333',
      expires_at: new Date(Date.now() + 60_000),
      revoked_at: null,
      user_agent: null,
      ip_address: null,
      created_at: new Date(),
    };

    sessionsService.findByTokenHash.mockResolvedValueOnce(activeSession);
    usersService.findOne.mockResolvedValueOnce(baseUser);

    const res = await service.refreshToken('raw-refresh-token');

    expect(res.accessToken).toBe('signed.jwt.token');
    expect(res.refreshToken).not.toBe('raw-refresh-token');
    expect(sessionsService.revokeById).toHaveBeenCalledWith(
      activeSession.id,
      expect.anything(),
    );
    expect(sessionsService.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ familyId: activeSession.family_id }),
      expect.anything(),
    );
  });

  it('revokes entire token family on refresh token reuse', async () => {
    const revokedSession: RefreshTokenSessionRecord = {
      id: '22222222-2222-4222-8222-222222222222',
      user_id: baseUser.id,
      token_hash: 'hash',
      family_id: '33333333-3333-4333-8333-333333333333',
      expires_at: new Date(Date.now() + 60_000),
      revoked_at: new Date(),
      user_agent: null,
      ip_address: null,
      created_at: new Date(),
    };

    sessionsService.findByTokenHash.mockResolvedValueOnce(revokedSession);

    await expect(service.refreshToken('reused-token')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(sessionsService.revokeFamily).toHaveBeenCalledWith(
      revokedSession.family_id,
      expect.anything(),
    );
    expect(auditLogsService.logAppend).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTH_REFRESH_REUSE_DETECTED' }),
      expect.anything(),
    );
  });
});
