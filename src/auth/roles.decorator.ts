import { SetMetadata } from '@nestjs/common';
import type { GlobalRole } from '../users/users.service.js';
import type { MembershipRole } from '../memberships/memberships.service.js';

export const IS_PUBLIC_KEY = 'isPublic';
export const ROLES_KEY = 'roles';
export const ORG_ROLES_KEY = 'orgRoles';

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const Roles = (...roles: GlobalRole[]) => SetMetadata(ROLES_KEY, roles);

export const OrgRoles = (...roles: MembershipRole[]) =>
  SetMetadata(ORG_ROLES_KEY, roles);
