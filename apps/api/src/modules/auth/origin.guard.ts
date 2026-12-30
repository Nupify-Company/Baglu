import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FastifyRequest } from 'fastify';
import type { Environment } from '../../config/env.validation.js';

/** CSRF defence for routes authenticated by cookie: the browser always sends
 *  Origin on a cross-site POST, and it must be one of CORS_ORIGINS. */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const origin = request.headers.origin;
    const allowed = this.config.get('CORS_ORIGINS', { infer: true });
    if (typeof origin === 'string' && allowed.includes(origin)) return true;
    throw new ForbiddenException('Origin not allowed');
  }
}
