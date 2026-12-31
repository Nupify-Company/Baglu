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

/** Sign-in sessions, found by the digests of their tokens. */
export abstract class SessionsRepository {
  abstract create(values: NewSession): Promise<void>;

  abstract findByAccessTokenHash(
    hash: string,
  ): Promise<SessionWithUser | undefined>;

  abstract findByRefreshTokenHash(
    hash: string,
  ): Promise<SessionWithUser | undefined>;

  /** The session whose refresh token was already replaced by this digest. */
  abstract findIdByPreviousRefreshTokenHash(
    hash: string,
  ): Promise<string | undefined>;

  /**
   * Swaps both tokens only if the presented refresh token is still the current
   * one, so two concurrent refreshes cannot both succeed.
   */
  abstract rotate(
    sessionId: string,
    currentRefreshTokenHash: string,
    next: TokenRotation,
  ): Promise<boolean>;

  abstract revoke(sessionId: string): Promise<void>;

  abstract revokeAllForUser(userId: string): Promise<void>;
}
