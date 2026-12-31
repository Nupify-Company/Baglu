import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';

export interface UserCredentials {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
}

/** Accounts that can sign in. */
export abstract class UsersRepository {
  /** Case-insensitive lookup by e-mail. */
  abstract findCredentialsByEmail(
    email: string,
  ): Promise<UserCredentials | undefined>;

  abstract markLoggedIn(userId: string): Promise<void>;

  /**
   * Finds a user by e-mail (case-insensitive) or creates one with the given,
   * already hashed, placeholder password. `created` tells the caller whether
   * the person still needs a reset link to choose a password.
   */
  abstract findOrCreate(
    tx: TenantTransaction,
    input: { name: string; email: string; unusablePasswordHash: string },
  ): Promise<{ id: string; created: boolean }>;
}
