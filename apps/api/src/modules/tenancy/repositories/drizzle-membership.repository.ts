import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { storeMembers, stores } from '../../../database/schema/index.js';
import type { TenantTransaction } from '../tenant-database.service.js';
import {
  type Membership,
  MembershipRepository,
} from './membership.repository.js';

@Injectable()
export class DrizzleMembershipRepository extends MembershipRepository {
  async find(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
  ): Promise<Membership | undefined> {
    const [row] = await tx
      .select({ role: storeMembers.role, storeStatus: stores.status })
      .from(storeMembers)
      .innerJoin(stores, eq(stores.id, storeMembers.storeId))
      .where(
        and(eq(storeMembers.storeId, storeId), eq(storeMembers.userId, userId)),
      )
      .limit(1);
    return row;
  }
}
