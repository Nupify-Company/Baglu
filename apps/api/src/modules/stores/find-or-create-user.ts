import { eq, sql } from 'drizzle-orm';
import { users } from '../../database/schema/index.js';
import type { TenantTransaction } from '../tenancy/tenant-database.service.js';

/**
 * Finds a user by email (case-insensitive) or creates one with the given,
 * already hashed, placeholder password. `created` tells the caller whether the
 * person still needs a reset link to choose a password.
 */
export async function findOrCreateUser(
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
