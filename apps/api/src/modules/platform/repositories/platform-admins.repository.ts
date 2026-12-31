export interface PlatformAdminRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string | null;
  isActive: boolean;
  mfaSecretEncrypted: string | null;
  mfaConfirmedAt: Date | null;
  enrollmentTokenHash: string | null;
  enrollmentExpiresAt: Date | null;
}

export interface PlatformSessionRecord {
  sessionId: string;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  revokedAt: Date | null;
  adminId: string;
  email: string;
  name: string;
  adminIsActive: boolean;
  mfaConfirmedAt: Date | null;
}

export class DuplicatePlatformAdminError extends Error {}

/** The accounts of the people who run the platform, and their sessions. */
export abstract class PlatformAdminsRepository {
  /** @throws DuplicatePlatformAdminError */
  abstract create(data: {
    email: string;
    name: string;
    enrollmentTokenHash: string;
    enrollmentExpiresAt: Date;
  }): Promise<void>;

  /** Only for an account that has not confirmed its authenticator yet. */
  abstract reissueEnrollment(
    email: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<boolean>;

  abstract findByEmail(email: string): Promise<PlatformAdminRecord | undefined>;

  /**
   * Sets the password and the (encrypted) authenticator secret and spends the
   * enrollment token, but only if that token is still the stored one.
   */
  abstract completeEnrollment(
    adminId: string,
    expectedTokenHash: string,
    passwordHash: string,
    mfaSecretEncrypted: string,
  ): Promise<boolean>;

  abstract confirmMfa(adminId: string): Promise<void>;

  /**
   * Remembers the authenticator step so a code works once. False when the step
   * is not newer than the last one accepted.
   */
  abstract acceptMfaStep(adminId: string, step: number): Promise<boolean>;

  abstract createSession(data: {
    adminId: string;
    tokenHash: string;
    idleExpiresAt: Date;
    absoluteExpiresAt: Date;
  }): Promise<void>;

  abstract findSession(
    tokenHash: string,
  ): Promise<PlatformSessionRecord | undefined>;

  abstract extendSession(sessionId: string, idleExpiresAt: Date): Promise<void>;

  abstract revokeSession(sessionId: string): Promise<void>;

  abstract purgeExpiredSessions(): Promise<void>;

  /** The running read-only look this admin has into this store, if any. */
  abstract findActiveImpersonation(
    adminId: string,
    storeId: string,
  ): Promise<{ id: string } | null>;
}
