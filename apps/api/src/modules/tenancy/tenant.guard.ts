import {
  BadRequestException,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { TENANT_SCOPED_KEY } from '../../common/decorators/tenant-scoped.decorator.js';
import { stores, storeMembers } from '../../database/schema/index.js';
import { TenantDatabase } from './tenant-database.service.js';

export type MemberRole = (typeof storeMembers.$inferSelect)['role'];

export interface TenantContext {
  storeId: string;
  userId: string;
  role: MemberRole;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by TenantGuard on @TenantScoped() routes. */
    tenant?: TenantContext;
  }
}

export const STORE_HEADER = 'x-store-id';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tenants: TenantDatabase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const scoped = this.reflector.getAllAndOverride<boolean | undefined>(
      TENANT_SCOPED_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!scoped) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const auth = request.auth;
    // Authentication comes first; never trust a tenant without a user.
    if (!auth) throw new UnauthorizedException('Authentication required');

    const requested = request.headers[STORE_HEADER];
    if (typeof requested !== 'string' || !requested) {
      throw new BadRequestException('X-Store-Id header is required');
    }
    if (!UUID.test(requested)) {
      throw new BadRequestException('X-Store-Id must be a UUID');
    }

    // Runs under row-level security with only the user in scope, so a user can
    // only ever see their own membership rows.
    const [membership] = await this.tenants.run(
      { userId: auth.user.id },
      (tx) =>
        tx
          .select({ role: storeMembers.role, status: stores.status })
          .from(storeMembers)
          .innerJoin(stores, eq(stores.id, storeMembers.storeId))
          .where(
            and(
              eq(storeMembers.storeId, requested),
              eq(storeMembers.userId, auth.user.id),
            ),
          )
          .limit(1),
    );

    // One answer for "no such store", "not a member" and "store suspended".
    if (!membership || membership.status !== 'ACTIVE') {
      throw new ForbiddenException('Store access denied');
    }

    request.tenant = {
      storeId: requested.toLowerCase(),
      userId: auth.user.id,
      role: membership.role,
    };
    return true;
  }
}
