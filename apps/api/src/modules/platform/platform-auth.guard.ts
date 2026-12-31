import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FastifyRequest } from 'fastify';
import type { Environment } from '../../config/env.validation.js';
import { isAllowedOrigin } from '../auth/origin.guard.js';
import {
  type PlatformPrincipal,
  PlatformSessionService,
} from './platform-session.service.js';

export const PLATFORM_COOKIE = 'baglu_pt';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by PlatformAuthGuard on platform routes. */
    platform?: PlatformPrincipal;
  }
}

/** Platform routes are not store routes: they carry their own session. */
@Injectable()
export class PlatformAuthGuard implements CanActivate {
  constructor(
    private readonly sessions: PlatformSessionService,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = request.cookies[PLATFORM_COOKIE];
    if (!token) throw new UnauthorizedException('Authentication required');
    if (
      !SAFE_METHODS.has(request.method) &&
      !isAllowedOrigin(
        request,
        this.config.get('CORS_ORIGINS', { infer: true }),
      )
    ) {
      throw new ForbiddenException('Origin not allowed');
    }
    const principal = await this.sessions.validate(token);
    if (!principal) throw new UnauthorizedException('Authentication required');
    request.platform = principal;
    return true;
  }
}
