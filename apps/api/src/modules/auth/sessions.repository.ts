import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';
import { sessions, users } from '../../database/schema/index.js';

export interface NewSession {
  userId: string;
  accessTokenHash: string;
  accessExpiresAt: Date;
  refreshTokenHash: string;
  refreshExpiresAt: Date;
  absoluteExpiresAt: Date;
  userAgent: string | null;
  ip: string | null;
}

export interface SessionWithUser {
  id: string;
  userId: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
  absoluteExpiresAt: Date;
  revokedAt: Date | null;
  userName: string;
  userEmail: string;
  userIsActive: boolean;
}

export interface TokenRotation {
  accessTokenHash: string;
  accessExpiresAt: Date;
  refreshTokenHash: string;
  refreshExpiresAt: Date;
  userAgent: string | null;
  ip: string | null;
}

const sessionWithUser = {
  id: sessions.id,
  userId: sessions.userId,
  accessExpiresAt: sessions.accessExpiresAt,
  refreshExpiresAt: sessions.refreshExpiresAt,
  absoluteExpiresAt: sessions.absoluteExpiresAt,
  revokedAt: sessions.revokedAt,
  userName: users.name,
  userEmail: users.email,
  userIsActive: users.isActive,
};

@Injectable()
export class SessionsRepository {
  constructor(private readonly database: DatabaseService) {}

  async create(values: NewSession): Promise<void> {
    await this.database.db.insert(sessions).values(values);
  }

  async findByAccessTokenHash(
    hash: string,
  ): Promise<SessionWithUser | undefined> {
    const [row] = await this.database.db
      .select(sessionWithUser)
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.accessTokenHash, hash))
      .limit(1);
    return row;
  }

  async findByRefreshTokenHash(
    hash: string,
  ): Promise<SessionWithUser | undefined> {
    const [row] = await this.database.db
      .select(sessionWithUser)
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(eq(sessions.refreshTokenHash, hash))
      .limit(1);
    return row;
  }

  /** The session whose refresh token was already replaced by this digest. */
  async findIdByPreviousRefreshTokenHash(
    hash: string,
  ): Promise<string | undefined> {
    const [row] = await this.database.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.previousRefreshTokenHash, hash))
      .limit(1);
    return row?.id;
  }

  /**
   * Swaps both tokens only if the presented refresh token is still the current
   * one, so two concurrent refreshes cannot both succeed.
   */
  async rotate(
    sessionId: string,
    currentRefreshTokenHash: string,
    next: TokenRotation,
  ): Promise<boolean> {
    const rows = await this.database.db
      .update(sessions)
      .set({
        accessTokenHash: next.accessTokenHash,
        accessExpiresAt: next.accessExpiresAt,
        refreshTokenHash: next.refreshTokenHash,
        refreshExpiresAt: next.refreshExpiresAt,
        previousRefreshTokenHash: currentRefreshTokenHash,
        userAgent: next.userAgent,
        ip: next.ip,
        lastUsedAt: new Date(),
      })
      .where(
        and(
          eq(sessions.id, sessionId),
          eq(sessions.refreshTokenHash, currentRefreshTokenHash),
          isNull(sessions.revokedAt),
        ),
      )
      .returning({ id: sessions.id });
    return rows.length === 1;
  }

  async revoke(sessionId: string): Promise<void> {
    await this.database.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.database.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }
}
