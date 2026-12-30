import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';
import { users } from '../../database/schema/index.js';

export interface UserCredentials {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  isActive: boolean;
}

@Injectable()
export class UsersRepository {
  constructor(private readonly database: DatabaseService) {}

  /** Case-insensitive lookup, backed by the users_email_ci_uq index. */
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
}
