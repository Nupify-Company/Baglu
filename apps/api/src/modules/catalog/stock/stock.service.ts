import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { lockProduct } from '../product-lookup.js';
import { ProductsRepository } from '../products/repositories/products.repository.js';
import {
  type MovementResult,
  type MovementType,
  StockRepository,
} from './repositories/stock.repository.js';

export type { MovementResult, MovementType };

export interface StockChange {
  variantId: string;
  type: MovementType;
  /** Units entering or leaving. Not used by ADJUSTMENT. */
  quantity?: number;
  /** For ADJUSTMENT: the counted stock the variant should end up with. */
  targetQuantity?: number;
  reason?: string;
}

export const INSUFFICIENT_STOCK = 'Insufficient stock';
export const MAX_STOCK_QUANTITY = 1_000_000;

@Injectable()
export class StockService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly stock: StockRepository,
    private readonly products: ProductsRepository,
  ) {}

  /** Standalone movement, in its own transaction. */
  move(
    tenant: TenantContext,
    productId: string,
    change: StockChange,
  ): Promise<MovementResult> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(this.products, tx, tenant.storeId, productId);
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
    const previous = await this.stock.lockBalance(
      tx,
      actor.storeId,
      change.variantId,
    );
    if (previous === undefined)
      throw new NotFoundException('Variant not found');

    const delta = this.delta(previous, change);
    const next = previous + delta;
    if (next < 0) throw new ConflictException(INSUFFICIENT_STOCK);
    if (next > MAX_STOCK_QUANTITY) {
      throw new BadRequestException(
        `Stock cannot exceed ${MAX_STOCK_QUANTITY} units`,
      );
    }

    await this.stock.setBalance(tx, actor.storeId, change.variantId, next);
    return this.stock.recordMovement(tx, actor.storeId, {
      variantId: change.variantId,
      userId: actor.userId,
      type: change.type,
      quantityDelta: delta,
      previousQuantity: previous,
      newQuantity: next,
      reason: change.reason?.trim() || null,
    });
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
