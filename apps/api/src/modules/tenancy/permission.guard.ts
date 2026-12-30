import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator.js';
import { type Permission, roleHasPermission } from './permissions.js';

export const PERMISSION_DENIED_MESSAGE = 'Insufficient permissions';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const permission = this.reflector.getAllAndOverride<Permission | undefined>(
      PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!permission) return true;

    const tenant = context.switchToHttp().getRequest<FastifyRequest>().tenant;
    // Fail closed: a permission without an active store is a wiring mistake.
    if (!tenant || !roleHasPermission(tenant.role, permission)) {
      throw new ForbiddenException(PERMISSION_DENIED_MESSAGE);
    }
    return true;
  }
}
