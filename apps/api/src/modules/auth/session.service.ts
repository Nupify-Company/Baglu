import { createHash, randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/env.validation.js';
import type { AuthenticatedUser } from './auth.service.js';
import {
  SessionsRepository,
  type SessionWithUser,
} from './repositories/sessions.repository.js';

export const INVALID_SESSION_MESSAGE = 'Invalid or expired session';

export interface ClientMeta {
  userAgent: string | null;
  ip: string | null;
}

export interface IssuedSession {
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  refreshExpiresAt: Date;
}

export interface AuthenticatedSession {
  sessionId: string;
  user: AuthenticatedUser;
}

/** Opaque, high-entropy random tokens; only their digests reach the database. */
const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

@Injectable()
export class SessionService {
  constructor(
    private readonly sessions: SessionsRepository,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  async createSession(
    userId: string,
    meta: ClientMeta,
  ): Promise<IssuedSession> {
    const now = new Date();
    const absoluteExpiresAt = this.after(
      now,
      this.config.get('SESSION_MAX_AGE_SECONDS', { infer: true }),
    );
    const issued = this.issue(now, absoluteExpiresAt);
    await this.sessions.create({
      userId,
      accessTokenHash: hashToken(issued.accessToken),
      accessExpiresAt: issued.accessExpiresAt,
      refreshTokenHash: hashToken(issued.refreshToken),
      refreshExpiresAt: issued.refreshExpiresAt,
      absoluteExpiresAt,
      userAgent: this.clip(meta.userAgent, 255),
      ip: this.clip(meta.ip, 45),
    });
    return issued;
  }

  /** Exchanges a refresh token for a new pair. The old token stops working. */
  async refresh(
    refreshToken: string,
    meta: ClientMeta,
  ): Promise<{ user: AuthenticatedUser; session: IssuedSession }> {
    const hash = hashToken(refreshToken);
    const current = await this.sessions.findByRefreshTokenHash(hash);

    if (!current) {
      // A token that was already replaced is being replayed: assume theft and
      // end the whole session, so the thief and the owner both have to log in.
      const reusedId =
        await this.sessions.findIdByPreviousRefreshTokenHash(hash);
      if (reusedId) await this.sessions.revoke(reusedId);
      throw new UnauthorizedException(INVALID_SESSION_MESSAGE);
    }

    const now = new Date();
    if (
      current.revokedAt ||
      current.refreshExpiresAt <= now ||
      current.absoluteExpiresAt <= now ||
      !current.userIsActive
    ) {
      if (!current.userIsActive) await this.sessions.revoke(current.id);
      throw new UnauthorizedException(INVALID_SESSION_MESSAGE);
    }

    const next = this.issue(now, current.absoluteExpiresAt);
    const rotated = await this.sessions.rotate(current.id, hash, {
      accessTokenHash: hashToken(next.accessToken),
      accessExpiresAt: next.accessExpiresAt,
      refreshTokenHash: hashToken(next.refreshToken),
      refreshExpiresAt: next.refreshExpiresAt,
      userAgent: this.clip(meta.userAgent, 255),
      ip: this.clip(meta.ip, 45),
    });
    if (!rotated) throw new UnauthorizedException(INVALID_SESSION_MESSAGE);

    return { user: this.toUser(current), session: next };
  }

  /** Used by the authentication guard (A03). Returns null when not valid. */
  async validateAccessToken(
    accessToken: string,
  ): Promise<AuthenticatedSession | null> {
    const session = await this.sessions.findByAccessTokenHash(
      hashToken(accessToken),
    );
    const now = new Date();
    if (
      !session ||
      session.revokedAt ||
      session.accessExpiresAt <= now ||
      session.absoluteExpiresAt <= now ||
      !session.userIsActive
    ) {
      return null;
    }
    return { sessionId: session.id, user: this.toUser(session) };
  }

  /** Logout. Silent when the token is unknown, so logout is idempotent. */
  async revokeByRefreshToken(refreshToken: string): Promise<void> {
    const session = await this.sessions.findByRefreshTokenHash(
      hashToken(refreshToken),
    );
    if (session) await this.sessions.revoke(session.id);
  }

  /** For password resets and account deactivation. */
  revokeAllForUser(userId: string): Promise<void> {
    return this.sessions.revokeAllForUser(userId);
  }

  private issue(now: Date, absoluteExpiresAt: Date): IssuedSession {
    const refreshExpiresAt = new Date(
      Math.min(
        this.after(
          now,
          this.config.get('REFRESH_TOKEN_TTL_SECONDS', { infer: true }),
        ).getTime(),
        absoluteExpiresAt.getTime(),
      ),
    );
    const accessExpiresAt = new Date(
      Math.min(
        this.after(
          now,
          this.config.get('ACCESS_TOKEN_TTL_SECONDS', { infer: true }),
        ).getTime(),
        refreshExpiresAt.getTime(),
      ),
    );
    return {
      accessToken: newToken(),
      accessExpiresAt,
      refreshToken: newToken(),
      refreshExpiresAt,
    };
  }

  private after(from: Date, seconds: number): Date {
    return new Date(from.getTime() + seconds * 1_000);
  }

  private clip(value: string | null, max: number): string | null {
    return value ? value.slice(0, max) : null;
  }

  private toUser(session: SessionWithUser): AuthenticatedUser {
    return {
      id: session.userId,
      name: session.userName,
      email: session.userEmail,
    };
  }
}
