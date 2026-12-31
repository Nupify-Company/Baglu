import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import { type Page, pageOffset } from '../../common/http/pagination.js';
import {
  isCheckViolation,
  isUniqueViolation,
} from '../../common/http/db-errors.js';
import { coupons, orders } from '../../database/schema/index.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../tenancy/tenant-database.service.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import { AuditService } from '../audit/audit.service.js';
import { discountFor } from './coupon-discount.js';
import type {
  CreateCouponDto,
  ListCouponsQueryDto,
  UpdateCouponDto,
} from './dto/coupon.dto.js';

export const INVALID_COUPON = 'This coupon is not valid';
export const COUPON_CODE_TAKEN = 'A coupon with this code already exists';

export type Coupon = Omit<typeof coupons.$inferSelect, 'storeId'>;

const publicColumns = {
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

export interface AppliedCoupon {
  id: string;
  code: string;
  discountCents: number;
}

@Injectable()
export class CouponsService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly audit: AuditService,
  ) {}

  async create(tenant: TenantContext, dto: CreateCouponDto): Promise<Coupon> {
    this.checkValue(dto.type, dto.value);
    this.checkExpiry(dto.expiresAt);
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      try {
        const [row] = await tx
          .insert(coupons)
          .values({
            storeId: tenant.storeId,
            code: dto.code,
            type: dto.type,
            value: dto.value,
            expiresAt: dto.expiresAt ?? null,
            maxUses: dto.maxUses ?? null,
            isActive: dto.isActive ?? true,
          })
          .returning(publicColumns);
        await this.audit.recordStoreUser(
          tx,
          tenant,
          'coupon.create',
          { type: 'coupon', id: row!.id },
          { code: dto.code, type: dto.type, value: dto.value },
        );
        return row!;
      } catch (error) {
        if (isUniqueViolation(error))
          throw new ConflictException(COUPON_CODE_TAKEN);
        throw error;
      }
    });
  }

  list(
    tenant: TenantContext,
    query: ListCouponsQueryDto,
  ): Promise<Page<Coupon>> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const filters: SQL[] = [eq(coupons.storeId, tenant.storeId)];
      if (query.active !== undefined)
        filters.push(eq(coupons.isActive, query.active));
      const where = and(...filters);
      const [{ total }] = await tx
        .select({ total: count() })
        .from(coupons)
        .where(where);
      const items = await tx
        .select(publicColumns)
        .from(coupons)
        .where(where)
        .orderBy(desc(coupons.createdAt), asc(coupons.id))
        .limit(query.pageSize)
        .offset(pageOffset(query));
      return { items, page: query.page, pageSize: query.pageSize, total };
    });
  }

  get(tenant: TenantContext, id: string): Promise<Coupon> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const [row] = await tx
        .select(publicColumns)
        .from(coupons)
        .where(and(eq(coupons.storeId, tenant.storeId), eq(coupons.id, id)))
        .limit(1);
      if (!row) throw new NotFoundException('Coupon not found');
      return row;
    });
  }

  update(
    tenant: TenantContext,
    id: string,
    dto: UpdateCouponDto,
  ): Promise<Coupon> {
    this.checkExpiry(dto.expiresAt);
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const [current] = await tx
        .select()
        .from(coupons)
        .where(and(eq(coupons.storeId, tenant.storeId), eq(coupons.id, id)))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Coupon not found');
      if (dto.value !== undefined) this.checkValue(current.type, dto.value);
      try {
        const [row] = await tx
          .update(coupons)
          .set({
            ...(dto.value !== undefined && { value: dto.value }),
            ...(dto.expiresAt !== undefined && { expiresAt: dto.expiresAt }),
            ...(dto.maxUses !== undefined && { maxUses: dto.maxUses }),
            ...(dto.isActive !== undefined && { isActive: dto.isActive }),
            updatedAt: sql`now()`,
          })
          .where(and(eq(coupons.storeId, tenant.storeId), eq(coupons.id, id)))
          .returning(publicColumns);
        await this.audit.recordStoreUser(
          tx,
          tenant,
          'coupon.update',
          { type: 'coupon', id },
          {
            fields: Object.keys(dto)
              .filter((key) => dto[key as keyof UpdateCouponDto] !== undefined)
              .sort(),
          },
        );
        return row!;
      } catch (error) {
        // maxUses below the uses already made.
        if (isCheckViolation(error)) {
          throw new ConflictException(
            'maxUses cannot be lower than the uses already made',
          );
        }
        throw error;
      }
    });
  }

  /** A coupon already used by an order is kept for the record; deactivate it instead. */
  remove(tenant: TenantContext, id: string): Promise<void> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const [current] = await tx
        .select({ id: coupons.id })
        .from(coupons)
        .where(and(eq(coupons.storeId, tenant.storeId), eq(coupons.id, id)))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Coupon not found');
      const [used] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.storeId, tenant.storeId), eq(orders.couponId, id)))
        .limit(1);
      if (used) {
        throw new ConflictException(
          'This coupon was used in orders; deactivate it instead',
        );
      }
      await tx
        .delete(coupons)
        .where(and(eq(coupons.storeId, tenant.storeId), eq(coupons.id, id)));
      await this.audit.recordStoreUser(tx, tenant, 'coupon.delete', {
        type: 'coupon',
        id,
      });
    });
  }

  /**
   * Validates a code against a subtotal and works out the discount. With
   * `redeem` it also takes one use, atomically: the coupon row is locked, so
   * two orders cannot both take the last use. Every failure gives the same
   * message, so codes cannot be probed.
   */
  async apply(
    tx: TenantTransaction,
    storeId: string,
    rawCode: string,
    subtotalCents: number,
    options: { redeem: boolean },
  ): Promise<AppliedCoupon> {
    const code = rawCode.trim().toUpperCase();
    const query = tx
      .select()
      .from(coupons)
      .where(and(eq(coupons.storeId, storeId), eq(coupons.code, code)))
      .limit(1);
    const [coupon] = await (options.redeem ? query.for('update') : query);
    if (
      !coupon ||
      !coupon.isActive ||
      (coupon.expiresAt && coupon.expiresAt <= new Date()) ||
      (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses)
    ) {
      throw new BadRequestException(INVALID_COUPON);
    }
    if (options.redeem) {
      await tx
        .update(coupons)
        .set({
          usedCount: sql`${coupons.usedCount} + 1`,
          updatedAt: sql`now()`,
        })
        .where(and(eq(coupons.storeId, storeId), eq(coupons.id, coupon.id)));
    }
    return {
      id: coupon.id,
      code: coupon.code,
      discountCents: discountFor(coupon.type, coupon.value, subtotalCents),
    };
  }

  /** A cancelled order gives its use back. */
  async release(tx: TenantTransaction, storeId: string, couponId: string) {
    await tx
      .update(coupons)
      .set({
        usedCount: sql`greatest(${coupons.usedCount} - 1, 0)`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(coupons.storeId, storeId), eq(coupons.id, couponId)));
  }

  private checkValue(type: 'PERCENT' | 'FIXED', value: number) {
    if (type === 'PERCENT' && value > 100) {
      throw new BadRequestException(
        'A percentage coupon must be between 1 and 100',
      );
    }
  }

  private checkExpiry(expiresAt: Date | null | undefined) {
    if (expiresAt && expiresAt <= new Date()) {
      throw new BadRequestException('expiresAt must be in the future');
    }
  }
}
