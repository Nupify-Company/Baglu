import type { MemberRole } from '../tenant.guard.js';
import type { TenantTransaction } from '../tenant-database.service.js';

export interface Membership {
  role: MemberRole;
  storeStatus: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
}

/** What the tenant guard needs to know about who may enter a store. */
export abstract class MembershipRepository {
  abstract find(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
  ): Promise<Membership | undefined>;
}
