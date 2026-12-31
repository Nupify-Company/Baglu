import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import type { MemberRole } from '../../tenancy/tenant.guard.js';

export interface StoreMember {
  userId: string;
  name: string;
  email: string;
  role: MemberRole;
  isActive: boolean;
  createdAt: Date;
}

/** Who belongs to a store and with which role. */
export abstract class MembersRepository {
  abstract list(tx: TenantTransaction, storeId: string): Promise<StoreMember[]>;

  abstract exists(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
  ): Promise<boolean>;

  abstract add(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
    role: MemberRole,
  ): Promise<void>;

  /** Locks the member's row until the transaction ends. */
  abstract findRoleForUpdate(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
  ): Promise<MemberRole | undefined>;

  /** Locks every owner row, so concurrent demotions cannot both succeed. */
  abstract lockOwnerIds(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<string[]>;

  abstract setRole(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
    role: MemberRole,
  ): Promise<void>;

  abstract remove(
    tx: TenantTransaction,
    storeId: string,
    userId: string,
  ): Promise<void>;
}
