import type { GlobalRole } from '../users/users.service.js';
import type { MembershipRole } from '../memberships/memberships.service.js';

export const GLOBAL_ROLES: readonly GlobalRole[] = ['USER', 'SYSTEM_ADMIN'];

export const MEMBERSHIP_ROLES: readonly MembershipRole[] = [
  'EMERGENCY_COORDINATOR',
  'RELIEF_ORGANIZATION',
  'SHELTER_MANAGER',
  'VOLUNTEER',
];

export type AppRole = GlobalRole | MembershipRole;
