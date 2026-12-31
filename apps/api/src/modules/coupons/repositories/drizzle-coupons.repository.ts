import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import {
  isCheckViolation,
  isUniqueViolation,
} from '../../../common/http/db-errors.js';
import { pageOffset, type Page } from '../../../common/http/pagination.js';
import { coupons, orders } from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import {
  type Coupon,
  type CouponChanges,
  CouponsRepository,
  DuplicateCouponCodeError,
  MaxUsesBelowUsedError,
  type NewCoupon,
} from './coupons.repository.js';

const columns = {
  id: coupons.id,
  code: coupons.code,
  type: coupons.type,
  value: coupons.value,
  expiresAt: coupons.expiresAt,
  maxUses: coupons.maxUses,
  usedCount: coupons.usedCount,
  isActive: coupons.isActive,
  createdAt: coupons.createdAt,
  updatedAt: coupons.updatedAt,
};

const inStore = (storeId: string, id: string) =>
  and(eq(coupons.storeId, storeId), eq(coupons.id, id));

@Injectable()
export class DrizzleCouponsRepository extends CouponsRepository {
  async create(
    tx: TenantTransaction,
    storeId: string,
    data: NewCoupon,
  ): Promise<Coupon> {
    try {
      const [row] = await tx
        .insert(coupons)
        .values({ storeId, ...data })
        .returning(columns);
      return row!;
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateCouponCodeError();
      throw error;
    }
  }

  async list(
    tx: TenantTransaction,
    storeId: string,
    filter: { active?: boolean; page: number; pageSize: number },
  ): Promise<Page<Coupon>> {
    const filters: SQL[] = [eq(coupons.storeId, storeId)];
    if (filter.active !== undefined)
      filters.push(eq(coupons.isActive, filter.active));
    const where = and(...filters);
    const [{ total }] = await tx
      .select({ total: count() })
      .from(coupons)
      .where(where);
    const items = await tx
      .select(columns)
      .from(coupons)
      .where(where)
      .orderBy(desc(coupons.createdAt), asc(coupons.id))
      .limit(filter.pageSize)
      .offset(pageOffset(filter));
    return { items, page: filter.page, pageSize: filter.pageSize, total };
  }

  async findById(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    options: { lock?: boolean } = {},
  ): Promise<Coupon | undefined> {
    const query = tx
      .select(columns)
      .from(coupons)
      .where(inStore(storeId, id))
      .limit(1);
    const [row] = await (options.lock ? query.for('update') : query);
    return row;
  }

  async findByCode(
    tx: TenantTransaction,
    storeId: string,
    code: string,
    options: { lock?: boolean } = {},
  ): Promise<Coupon | undefined> {
    const query = tx
      .select(columns)
      .from(coupons)
      .where(and(eq(coupons.storeId, storeId), eq(coupons.code, code)))
      .limit(1);
    const [row] = await (options.lock ? query.for('update') : query);
    return row;
  }

  async update(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    changes: CouponChanges,
  ): Promise<Coupon> {
    try {
      const [row] = await tx
        .update(coupons)
        .set({ ...changes, updatedAt: sql`now()` })
        .where(inStore(storeId, id))
        .returning(columns);
      return row!;
    } catch (error) {
      if (isCheckViolation(error)) throw new MaxUsesBelowUsedError();
      throw error;
    }
  }

  async delete(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void> {
    await tx.delete(coupons).where(inStore(storeId, id));
  }

  async isUsedByOrders(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<boolean> {
    const [used] = await tx
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.storeId, storeId), eq(orders.couponId, id)))
      .limit(1);
    return used !== undefined;
  }

  async addUse(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void> {
    await tx
      .update(coupons)
      .set({
        usedCount: sql`${coupons.usedCount} + 1`,
        updatedAt: sql`now()`,
      })
      .where(inStore(storeId, id));
  }

  async removeUse(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void> {
    await tx
      .update(coupons)
      .set({
        usedCount: sql`greatest(${coupons.usedCount} - 1, 0)`,
        updatedAt: sql`now()`,
      })
      .where(inStore(storeId, id));
  }
}
