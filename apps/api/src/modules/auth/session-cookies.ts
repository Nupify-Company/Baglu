import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Environment } from '../../config/env.validation.js';
import type { IssuedSession } from './session.service.js';

export const ACCESS_COOKIE = 'baglu_at';
export const REFRESH_COOKIE = 'baglu_rt';

/**
 * Cookie strategy (A02):
 * - HttpOnly, so scripts cannot read the tokens.
 * - Secure in production, so they only travel over HTTPS.
 * - SameSite=Lax. The app and the API live under one parent domain, so
 *   COOKIE_DOMAIN (e.g. .example.com) lets both subdomains share the cookie
 *   without ever using SameSite=None.
 * - The refresh cookie is scoped to the /auth routes only.
 * - CSRF: SameSite does not separate sibling subdomains, so the cookie-driven
 *   routes (refresh, logout) also require an allowed Origin (OriginGuard).
 */
@Injectable()
export class SessionCookies {
  constructor(private readonly config: ConfigService<Environment, true>) {}

  set(reply: FastifyReply, session: IssuedSession): void {
    reply.setCookie(ACCESS_COOKIE, session.accessToken, {
      ...this.base(),
      path: '/',
      expires: session.accessExpiresAt,
    });
    reply.setCookie(REFRESH_COOKIE, session.refreshToken, {
      ...this.base(),
      path: this.refreshPath(),
      expires: session.refreshExpiresAt,
    });
  }

  clear(reply: FastifyReply): void {
    reply.clearCookie(ACCESS_COOKIE, { ...this.base(), path: '/' });
    reply.clearCookie(REFRESH_COOKIE, {
      ...this.base(),
      path: this.refreshPath(),
    });
  }

  accessToken(request: FastifyRequest): string | undefined {
    return request.cookies[ACCESS_COOKIE] || undefined;
  }

  refreshToken(request: FastifyRequest): string | undefined {
    return request.cookies[REFRESH_COOKIE] || undefined;
  }

  private base() {
    return {
      httpOnly: true,
      secure: this.config.get('NODE_ENV', { infer: true }) === 'production',
      sameSite: 'lax' as const,
      domain: this.config.get('COOKIE_DOMAIN', { infer: true }),
    };
  }

  private refreshPath(): string {
    const prefix = this.config.get('API_PREFIX', { infer: true });
    const version = this.config.get('API_VERSION', { infer: true });
    return `/${prefix}/v${version}/auth`;
  }
}
