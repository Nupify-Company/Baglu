import type { Page } from '../../../common/http/pagination.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';

export interface Coupon {
  id: string;
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  expiresAt: Date | null;
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewCoupon {
  code: string;
  type: 'PERCENT' | 'FIXED';
  value: number;
  expiresAt: Date | null;
  maxUses: number | null;
  isActive: boolean;
}

export type CouponChanges = Partial<
  Pick<Coupon, 'value' | 'expiresAt' | 'maxUses' | 'isActive'>
>;

export class DuplicateCouponCodeError extends Error {}
export class MaxUsesBelowUsedError extends Error {}

/**
 * Where coupons are stored. The service holds the rules and only talks to
 * this contract; every call runs inside the tenant transaction it is given.
 */
export abstract class CouponsRepository {
  /** @throws DuplicateCouponCodeError when the store already has the code. */
  abstract create(
    tx: TenantTransaction,
    storeId: string,
    data: NewCoupon,
  ): Promise<Coupon>;

  abstract list(
    tx: TenantTransaction,
    storeId: string,
    filter: { active?: boolean; page: number; pageSize: number },
  ): Promise<Page<Coupon>>;

  /** With `lock`, the row stays locked until the transaction ends. */
  abstract findById(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    options?: { lock?: boolean },
  ): Promise<Coupon | undefined>;

  abstract findByCode(
    tx: TenantTransaction,
    storeId: string,
    code: string,
    options?: { lock?: boolean },
  ): Promise<Coupon | undefined>;

  /** @throws MaxUsesBelowUsedError when maxUses would fall below the uses made. */
  abstract update(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    changes: CouponChanges,
  ): Promise<Coupon>;

  abstract delete(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void>;

  abstract isUsedByOrders(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<boolean>;

  abstract addUse(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void>;

  abstract removeUse(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void>;
}
