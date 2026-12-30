import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FastifyRequest } from 'fastify';
import type { Environment } from '../../config/env.validation.js';

/** True when the request carries an Origin that is in CORS_ORIGINS. */
export function isAllowedOrigin(
  request: FastifyRequest,
  allowedOrigins: readonly string[],
): boolean {
  const origin = request.headers.origin;
  return typeof origin === 'string' && allowedOrigins.includes(origin);
}

/** CSRF defence for routes authenticated by cookie: the browser always sends
 *  Origin on a cross-site POST, and it must be one of CORS_ORIGINS. */
@Injectable()
export class OriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    if (
      isAllowedOrigin(request, this.config.get('CORS_ORIGINS', { infer: true }))
    ) {
      return true;
    }
    throw new ForbiddenException('Origin not allowed');
  }
}

// Login also sets cookies. Keep clients without Origin (e.g. CLI) supported.
@Injectable()
export class LoginOriginGuard extends OriginGuard {
  override canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    return request.headers.origin === undefined || super.canActivate(context);
  }
}
