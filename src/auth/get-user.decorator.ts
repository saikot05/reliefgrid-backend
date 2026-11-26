import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { GlobalRole } from '../users/users.service.js';
import type { MembershipRecord } from '../memberships/memberships.service.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  full_name: string;
  phone: string | null;
  global_role: GlobalRole;
  is_active: boolean;
  activeMembership?: MembershipRecord;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export const GetUser = createParamDecorator(
  (
    data: keyof AuthenticatedUser | undefined,
    context: ExecutionContext,
  ): AuthenticatedUser | AuthenticatedUser[keyof AuthenticatedUser] | undefined => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) return undefined;
    return data ? user[data] : user;
  },
);
