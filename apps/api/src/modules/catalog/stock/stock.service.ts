import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import {
  inventoryMovements,
  productVariants,
} from '../../../database/schema/index.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { lockProduct } from '../product-lookup.js';

export type MovementType = 'IN' | 'OUT' | 'ADJUSTMENT' | 'RETURN';

export interface StockChange {
  variantId: string;
  type: MovementType;
  /** Units entering or leaving. Not used by ADJUSTMENT. */
  quantity?: number;
  /** For ADJUSTMENT: the counted stock the variant should end up with. */
  targetQuantity?: number;
  reason?: string;
}

export interface MovementResult {
  id: string;
  variantId: string;
  type: MovementType;
  quantityDelta: number;
  previousQuantity: number;
  newQuantity: number;
  reason: string | null;
  createdAt: Date;
}

export const INSUFFICIENT_STOCK = 'Insufficient stock';
export const MAX_STOCK_QUANTITY = 1_000_000;

@Injectable()
export class StockService {
  constructor(private readonly tenants: TenantDatabase) {}

  /** Standalone movement, in its own transaction. */
  move(
    tenant: TenantContext,
    productId: string,
    change: StockChange,
  ): Promise<MovementResult> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(tx, tenant.storeId, productId);
      return this.apply(tx, tenant, change);
    });
  }

  /**
   * Applies one movement inside the caller's transaction, so other writes (an
   * order status change, a new variant) succeed or fail together with it.
   *
   * The variant row is locked first, so concurrent movements on it queue up
   * and each one sees the balance left by the previous. The balance can never
   * go below zero, and the movement records the balance before and after.
   */
  async apply(
    tx: TenantTransaction,
    actor: { storeId: string; userId: string },
    change: StockChange,
  ): Promise<MovementResult> {
    const [variant] = await tx
      .select({ stock: productVariants.stockQuantity })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.storeId, actor.storeId),
          eq(productVariants.id, change.variantId),
        ),
      )
      .for('update')
      .limit(1);
    if (!variant) throw new NotFoundException('Variant not found');

    const previous = variant.stock;
    const delta = this.delta(previous, change);
    const next = previous + delta;
    if (next < 0) throw new ConflictException(INSUFFICIENT_STOCK);
    if (next > MAX_STOCK_QUANTITY) {
      throw new BadRequestException(
        `Stock cannot exceed ${MAX_STOCK_QUANTITY} units`,
      );
    }

    await tx
      .update(productVariants)
      .set({ stockQuantity: next })
      .where(
        and(
          eq(productVariants.storeId, actor.storeId),
          eq(productVariants.id, change.variantId),
        ),
      );
    const [movement] = await tx
      .insert(inventoryMovements)
      .values({
        storeId: actor.storeId,
        variantId: change.variantId,
        userId: actor.userId,
        type: change.type,
        quantityDelta: delta,
        previousQuantity: previous,
        newQuantity: next,
        reason: change.reason?.trim() || null,
      })
      .returning();
    return {
      id: movement!.id,
      variantId: movement!.variantId,
      type: movement!.type,
      quantityDelta: movement!.quantityDelta,
      previousQuantity: movement!.previousQuantity,
      newQuantity: movement!.newQuantity,
      reason: movement!.reason,
      createdAt: movement!.createdAt,
    };
  }

  private delta(previous: number, change: StockChange): number {
    if (change.type === 'ADJUSTMENT') {
      if (change.targetQuantity === undefined) {
        throw new BadRequestException('targetQuantity is required');
      }
      const delta = change.targetQuantity - previous;
      if (delta === 0) {
        throw new BadRequestException('Stock already has that quantity');
      }
      return delta;
    }
    const quantity = change.quantity;
    if (!Number.isInteger(quantity) || quantity! <= 0) {
      throw new BadRequestException('quantity must be a positive integer');
    }
    return change.type === 'OUT' ? -quantity! : quantity!;
  }
}
