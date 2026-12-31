import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Page } from '../../common/http/pagination.js';
import { AuditService } from '../audit/audit.service.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../tenancy/tenant-database.service.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import { discountFor } from './coupon-discount.js';
import type {
  CreateCouponDto,
  ListCouponsQueryDto,
  UpdateCouponDto,
} from './dto/coupon.dto.js';
import {
  type Coupon,
  CouponsRepository,
  DuplicateCouponCodeError,
  MaxUsesBelowUsedError,
} from './repositories/coupons.repository.js';

export type { Coupon };

export const INVALID_COUPON = 'This coupon is not valid';
export const COUPON_CODE_TAKEN = 'A coupon with this code already exists';

export interface AppliedCoupon {
  id: string;
  code: string;
  discountCents: number;
}

@Injectable()
export class CouponsService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly coupons: CouponsRepository,
    private readonly audit: AuditService,
  ) {}

  async create(tenant: TenantContext, dto: CreateCouponDto): Promise<Coupon> {
    this.checkValue(dto.type, dto.value);
    this.checkExpiry(dto.expiresAt);
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      try {
        const coupon = await this.coupons.create(tx, tenant.storeId, {
          code: dto.code,
          type: dto.type,
          value: dto.value,
          expiresAt: dto.expiresAt ?? null,
          maxUses: dto.maxUses ?? null,
          isActive: dto.isActive ?? true,
        });
        await this.audit.recordStoreUser(
          tx,
          tenant,
          'coupon.create',
          { type: 'coupon', id: coupon.id },
          { code: dto.code, type: dto.type, value: dto.value },
        );
        return coupon;
      } catch (error) {
        if (error instanceof DuplicateCouponCodeError)
          throw new ConflictException(COUPON_CODE_TAKEN);
        throw error;
      }
    });
  }

  list(
    tenant: TenantContext,
    query: ListCouponsQueryDto,
  ): Promise<Page<Coupon>> {
    return this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.coupons.list(tx, tenant.storeId, {
        active: query.active,
        page: query.page,
        pageSize: query.pageSize,
      }),
    );
  }

  get(tenant: TenantContext, id: string): Promise<Coupon> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const coupon = await this.coupons.findById(tx, tenant.storeId, id);
      if (!coupon) throw new NotFoundException('Coupon not found');
      return coupon;
    });
  }

  update(
    tenant: TenantContext,
    id: string,
    dto: UpdateCouponDto,
  ): Promise<Coupon> {
    this.checkExpiry(dto.expiresAt);
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const current = await this.coupons.findById(tx, tenant.storeId, id, {
        lock: true,
      });
      if (!current) throw new NotFoundException('Coupon not found');
      if (dto.value !== undefined) this.checkValue(current.type, dto.value);
      try {
        const updated = await this.coupons.update(tx, tenant.storeId, id, {
          ...(dto.value !== undefined && { value: dto.value }),
          ...(dto.expiresAt !== undefined && { expiresAt: dto.expiresAt }),
          ...(dto.maxUses !== undefined && { maxUses: dto.maxUses }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        });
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
        return updated;
      } catch (error) {
        if (error instanceof MaxUsesBelowUsedError) {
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
      const current = await this.coupons.findById(tx, tenant.storeId, id, {
        lock: true,
      });
      if (!current) throw new NotFoundException('Coupon not found');
      if (await this.coupons.isUsedByOrders(tx, tenant.storeId, id)) {
        throw new ConflictException(
          'This coupon was used in orders; deactivate it instead',
        );
      }
      await this.coupons.delete(tx, tenant.storeId, id);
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
    const coupon = await this.coupons.findByCode(tx, storeId, code, {
      lock: options.redeem,
    });
    if (
      !coupon ||
      !coupon.isActive ||
      (coupon.expiresAt && coupon.expiresAt <= new Date()) ||
      (coupon.maxUses !== null && coupon.usedCount >= coupon.maxUses)
    ) {
      throw new BadRequestException(INVALID_COUPON);
    }
    if (options.redeem) await this.coupons.addUse(tx, storeId, coupon.id);
    return {
      id: coupon.id,
      code: coupon.code,
      discountCents: discountFor(coupon.type, coupon.value, subtotalCents),
    };
  }

  /** A cancelled order gives its use back. */
  release(tx: TenantTransaction, storeId: string, couponId: string) {
    return this.coupons.removeUse(tx, storeId, couponId);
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
