import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../../../database/database.service.js';
import { users } from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import { type UserCredentials, UsersRepository } from './users.repository.js';

@Injectable()
export class DrizzleUsersRepository extends UsersRepository {
  constructor(private readonly database: DatabaseService) {
    super();
  }

  /** Backed by the users_email_ci_uq index. */
  async findCredentialsByEmail(
    email: string,
  ): Promise<UserCredentials | undefined> {
    const [user] = await this.database.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        passwordHash: users.passwordHash,
        isActive: users.isActive,
      })
      .from(users)
      .where(sql`lower(${users.email}) = lower(${email})`)
      .limit(1);
    return user;
  }

  async markLoggedIn(userId: string): Promise<void> {
    await this.database.db
      .update(users)
      .set({ lastLoginAt: new Date() })
      .where(eq(users.id, userId));
  }

  async findOrCreate(
    tx: TenantTransaction,
    input: { name: string; email: string; unusablePasswordHash: string },
  ): Promise<{ id: string; created: boolean }> {
    const [existing] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(sql`lower(${users.email})`, input.email))
      .limit(1);
    if (existing) return { id: existing.id, created: false };
    const [created] = await tx
      .insert(users)
      .values({
        name: input.name,
        email: input.email,
        passwordHash: input.unusablePasswordHash,
      })
      .returning({ id: users.id });
    return { id: created!.id, created: true };
  }
}
