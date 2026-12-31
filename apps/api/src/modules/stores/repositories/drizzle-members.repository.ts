import { Injectable } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { storeMembers, users } from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import type { MemberRole } from '../../tenancy/tenant.guard.js';
import { MembersRepository, type StoreMember } from './members.repository.js';

const ofMember = (storeId: string, userId: string) =>
  and(eq(storeMembers.storeId, storeId), eq(storeMembers.userId, userId));

@Injectable()
export class DrizzleMembersRepository extends MembersRepository {
  list(tx: TenantTransaction, storeId: string): Promise<StoreMember[]> {
    return tx
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        role: storeMembers.role,
        isActive: users.isActive,
        createdAt: storeMembers.createdAt,
      })
      .from(storeMembers)
      .innerJoin(users, eq(users.id, storeMembers.userId))
      .where(eq(storeMembers.storeId, storeId))
      .orderBy(asc(storeMembers.createdAt), asc(users.email));
  }

  async exists(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
  ): Promise<boolean> {
    const [row] = await tx
      .select({ id: storeMembers.id })
      .from(storeMembers)
      .where(ofMember(storeId, userId))
      .limit(1);
    return row !== undefined;
  }

  async add(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
    role: MemberRole,
  ): Promise<void> {
    await tx.insert(storeMembers).values({ storeId, userId, role });
  }

  async findRoleForUpdate(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
  ): Promise<MemberRole | undefined> {
    const [row] = await tx
      .select({ role: storeMembers.role })
      .from(storeMembers)
      .where(ofMember(storeId, userId))
      .for('update')
      .limit(1);
    return row?.role;
  }

  async lockOwnerIds(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<string[]> {
    const owners = await tx
      .select({ userId: storeMembers.userId })
      .from(storeMembers)
      .where(
        and(eq(storeMembers.storeId, storeId), eq(storeMembers.role, 'OWNER')),
      )
      .for('update');
    return owners.map((owner) => owner.userId);
  }

  async setRole(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
    role: MemberRole,
  ): Promise<void> {
    await tx
      .update(storeMembers)
      .set({ role })
      .where(ofMember(storeId, userId));
  }

  async remove(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
  ): Promise<void> {
    await tx.delete(storeMembers).where(ofMember(storeId, userId));
  }
}
