/** Single-use password reset tokens, stored as digests. */
export abstract class PasswordResetRepository {
  /** Stores a new token and retires any earlier unused one for the user. */
  abstract create(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void>;

  /**
   * Consumes the token, sets the new password and revokes every session, all
   * or nothing. Returns false when the token is unknown, used or expired. A
   * token works only once, even under concurrent requests.
   */
  abstract consume(
    tokenHash: string,
    passwordHash: string,
    now: Date,
  ): Promise<boolean>;
}
