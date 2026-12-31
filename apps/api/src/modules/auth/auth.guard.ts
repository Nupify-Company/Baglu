import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { IS_PUBLIC_KEY } from '../../common/decorators/public.decorator.js';
import { TENANT_SCOPED_KEY } from '../../common/decorators/tenant-scoped.decorator.js';
import type { Environment } from '../../config/env.validation.js';
import { isAllowedOrigin } from './origin.guard.js';
import { SessionCookies } from './session-cookies.js';
import {
  type AuthenticatedSession,
  SessionService,
} from './session.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by AuthGuard on private routes. */
    auth?: AuthenticatedSession;
  }
}

export const AUTH_REQUIRED_MESSAGE = 'Authentication required';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function bearerToken(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  if (typeof header !== 'string') return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}

/**
 * Global guard (default deny): a route is private unless it is marked
 * @Public(). The access token comes from the Authorization header or from
 * the HttpOnly session cookie.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly cookies: SessionCookies,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const bearer = bearerToken(request);
    const token = bearer ?? this.cookies.accessToken(request);
    if (!token) {
      // A platform admin's read-only look into a store arrives with the
      // platform cookie; TenantGuard checks the impersonation behind it.
      const scoped = this.reflector.getAllAndOverride<boolean | undefined>(
        TENANT_SCOPED_KEY,
        [context.getHandler(), context.getClass()],
      );
      if (
        scoped &&
        SAFE_METHODS.has(request.method) &&
        request.cookies.baglu_pt
      ) {
        return true;
      }
      throw new UnauthorizedException(AUTH_REQUIRED_MESSAGE);
    }

    // Browsers attach cookies by themselves, so a state-changing request that
    // relies on the cookie must come from an allowed Origin (CSRF). A bearer
    // header is never attached automatically and needs no such check.
    if (
      !bearer &&
      !SAFE_METHODS.has(request.method) &&
      !isAllowedOrigin(
        request,
        this.config.get('CORS_ORIGINS', { infer: true }),
      )
    ) {
      throw new ForbiddenException('Origin not allowed');
    }

    const auth = await this.sessions.validateAccessToken(token);
    if (!auth) throw new UnauthorizedException(AUTH_REQUIRED_MESSAGE);
    request.auth = auth;
    return true;
  }
}
