import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard.js';
import type { MembershipsService } from '../memberships/memberships.service.js';
import type { AuthenticatedUser } from './get-user.decorator.js';
import { IS_PUBLIC_KEY, ORG_ROLES_KEY, ROLES_KEY } from './roles.decorator.js';

function createContext(
  user: AuthenticatedUser | undefined,
  headers: Record<string, string> = {},
): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => ({
        user,
        headers,
        params: {},
        body: {},
      }),
    }),
  } as unknown as ExecutionContext;
}

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let reflector: { getAllAndOverride: jest.Mock };
  let membershipsService: { findActiveByUserAndOrganization: jest.Mock };

  const normalUser: AuthenticatedUser = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'user@reliefgrid.org',
    full_name: 'Normal User',
    phone: null,
    global_role: 'USER',
    is_active: true,
  };

  const adminUser: AuthenticatedUser = {
    ...normalUser,
    id: '99999999-9999-4999-8999-999999999999',
    global_role: 'SYSTEM_ADMIN',
  };

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    membershipsService = { findActiveByUserAndOrganization: jest.fn() };
    guard = new RolesGuard(
      reflector as unknown as Reflector,
      membershipsService as unknown as MembershipsService,
    );
  });

  it('allows SYSTEM_ADMIN when @Roles("SYSTEM_ADMIN") is required', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === IS_PUBLIC_KEY) return false;
      if (key === ROLES_KEY) return ['SYSTEM_ADMIN'];
      if (key === ORG_ROLES_KEY) return undefined;
      return undefined;
    });

    await expect(guard.canActivate(createContext(adminUser))).resolves.toBe(
      true,
    );
  });

  it('denies USER when @Roles("SYSTEM_ADMIN") is required', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === IS_PUBLIC_KEY) return false;
      if (key === ROLES_KEY) return ['SYSTEM_ADMIN'];
      if (key === ORG_ROLES_KEY) return undefined;
      return undefined;
    });

    await expect(guard.canActivate(createContext(normalUser))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('allows @OrgRoles when user has active membership in target organization', async () => {
    const orgId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === IS_PUBLIC_KEY) return false;
      if (key === ROLES_KEY) return undefined;
      if (key === ORG_ROLES_KEY) return ['RELIEF_ORGANIZATION'];
      return undefined;
    });
    membershipsService.findActiveByUserAndOrganization.mockResolvedValueOnce([
      {
        id: 'm1',
        user_id: normalUser.id,
        organization_id: orgId,
        role: 'RELIEF_ORGANIZATION',
        status: 'ACTIVE',
      },
    ]);

    await expect(
      guard.canActivate(
        createContext({ ...normalUser }, { 'x-organization-id': orgId }),
      ),
    ).resolves.toBe(true);
  });

  it('denies @OrgRoles when user has no membership in target organization (org isolation)', async () => {
    const orgId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === IS_PUBLIC_KEY) return false;
      if (key === ROLES_KEY) return undefined;
      if (key === ORG_ROLES_KEY) return ['RELIEF_ORGANIZATION'];
      return undefined;
    });
    membershipsService.findActiveByUserAndOrganization.mockResolvedValueOnce([]);

    await expect(
      guard.canActivate(
        createContext({ ...normalUser }, { 'x-organization-id': orgId }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});
