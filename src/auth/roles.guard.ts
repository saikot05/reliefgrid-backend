import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { GlobalRole } from '../users/users.service.js';
import {
  MembershipsService,
  type MembershipRole,
} from '../memberships/memberships.service.js';
import type { AuthenticatedRequest } from './get-user.decorator.js';
import { IS_PUBLIC_KEY, ORG_ROLES_KEY, ROLES_KEY } from './roles.decorator.js';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly membershipsService: MembershipsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const requiredGlobalRoles = this.reflector.getAllAndOverride<GlobalRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    const requiredOrgRoles = this.reflector.getAllAndOverride<
      MembershipRole[]
    >(ORG_ROLES_KEY, [context.getHandler(), context.getClass()]);

    if (
      (!requiredGlobalRoles || requiredGlobalRoles.length === 0) &&
      (!requiredOrgRoles || requiredOrgRoles.length === 0)
    ) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) {
      return false;
    }

    // SYSTEM_ADMIN bypasses org-role restrictions when SYSTEM_ADMIN is allowed or no global role restricts it
    if (user.global_role === 'SYSTEM_ADMIN') {
      if (
        !requiredGlobalRoles ||
        requiredGlobalRoles.includes('SYSTEM_ADMIN')
      ) {
        return true;
      }
    }

    if (
      requiredGlobalRoles &&
      requiredGlobalRoles.length > 0 &&
      requiredGlobalRoles.includes(user.global_role)
    ) {
      return true;
    }

    if (requiredOrgRoles && requiredOrgRoles.length > 0) {
      const organizationId = this.extractOrganizationId(request);
      if (!organizationId) {
        throw new ForbiddenException(
          'Organization context (x-organization-id or organizationId) is required',
        );
      }

      const memberships =
        await this.membershipsService.findActiveByUserAndOrganization(
          user.id,
          organizationId,
        );
      const matching = memberships.find((m) =>
        requiredOrgRoles.includes(m.role as MembershipRole),
      );
      if (!matching) {
        throw new ForbiddenException(
          'Insufficient organization role or membership is not active',
        );
      }

      user.activeMembership = matching;
      return true;
    }

    throw new ForbiddenException('Insufficient permissions');
  }

  private extractOrganizationId(
    request: AuthenticatedRequest,
  ): string | undefined {
    const headerVal = request.headers['x-organization-id'];
    if (typeof headerVal === 'string' && headerVal.trim().length > 0) {
      return headerVal.trim();
    }
    const paramOrgId = request.params?.['organizationId'];
    if (typeof paramOrgId === 'string' && paramOrgId.trim().length > 0) {
      return paramOrgId.trim();
    }
    const body = request.body as Record<string, unknown> | undefined;
    if (
      body &&
      typeof body['organizationId'] === 'string' &&
      body['organizationId'].trim().length > 0
    ) {
      return body['organizationId'].trim();
    }
    return undefined;
  }
}
