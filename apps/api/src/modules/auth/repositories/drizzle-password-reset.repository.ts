import { Injectable } from '@nestjs/common';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { DatabaseService } from '../../../database/database.service.js';
import {
  passwordResetTokens,
  sessions,
  users,
} from '../../../database/schema/index.js';

import { PasswordResetRepository } from './password-reset.repository.js';

@Injectable()
export class DrizzlePasswordResetRepository extends PasswordResetRepository {
  constructor(private readonly database: DatabaseService) {
    super();
  }

  /** Stores a new token and retires any earlier unused one for the user. */
  async create(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await tx
        .update(passwordResetTokens)
        .set({ usedAt: new Date() })
        .where(
          and(
            eq(passwordResetTokens.userId, userId),
            isNull(passwordResetTokens.usedAt),
          ),
        );
      await tx
        .insert(passwordResetTokens)
        .values({ userId, tokenHash, expiresAt });
    });
  }

  /**
   * Consumes the token, sets the new password and revokes every session in one
   * transaction. Returns false when the token is unknown, used or expired. The
   * conditional UPDATE makes consumption atomic, so a token works only once even
   * under concurrent requests.
   */
  async consume(
    tokenHash: string,
    passwordHash: string,
    now: Date,
  ): Promise<boolean> {
    return this.database.db.transaction(async (tx) => {
      const [token] = await tx
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(passwordResetTokens.tokenHash, tokenHash),
            isNull(passwordResetTokens.usedAt),
            gt(passwordResetTokens.expiresAt, now),
          ),
        )
        .returning({ userId: passwordResetTokens.userId });
      if (!token) return false;

      await tx
        .update(users)
        .set({ passwordHash, updatedAt: now })
        .where(eq(users.id, token.userId));
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(
          and(eq(sessions.userId, token.userId), isNull(sessions.revokedAt)),
        );
      // Any other outstanding reset link for this account dies with this one.
      await tx
        .update(passwordResetTokens)
        .set({ usedAt: now })
        .where(
          and(
            eq(passwordResetTokens.userId, token.userId),
            isNull(passwordResetTokens.usedAt),
          ),
        );
      return true;
    });
  }
}
