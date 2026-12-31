import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, lt, type SQL } from 'drizzle-orm';
import { pageOffset, type Page } from '../../../../common/http/pagination.js';
import {
  inventoryMovements,
  productVariants,
  products,
  users,
} from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import {
  type MovementResult,
  type NewMovement,
  type StockHistoryEntry,
  type StockHistoryFilter,
  StockRepository,
} from './stock.repository.js';

const variantOf = (storeId: string, variantId: string) =>
  and(eq(productVariants.storeId, storeId), eq(productVariants.id, variantId));

@Injectable()
export class DrizzleStockRepository extends StockRepository {
  async lockBalance(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
  ): Promise<number | undefined> {
    const [variant] = await tx
      .select({ stock: productVariants.stockQuantity })
      .from(productVariants)
      .where(variantOf(storeId, variantId))
      .for('update')
      .limit(1);
    return variant?.stock;
  }

  async setBalance(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
    quantity: number,
  ): Promise<void> {
    await tx
      .update(productVariants)
      .set({ stockQuantity: quantity })
      .where(variantOf(storeId, variantId));
  }

  async recordMovement(
    tx: TenantTransaction,
    storeId: string,
    movement: NewMovement,
  ): Promise<MovementResult> {
    const [row] = await tx
      .insert(inventoryMovements)
      .values({ storeId, ...movement })
      .returning();
    return {
      id: row!.id,
      variantId: row!.variantId,
      type: row!.type,
      quantityDelta: row!.quantityDelta,
      previousQuantity: row!.previousQuantity,
      newQuantity: row!.newQuantity,
      reason: row!.reason,
      createdAt: row!.createdAt,
    };
  }

  async history(
    tx: TenantTransaction,
    storeId: string,
    filter: StockHistoryFilter,
  ): Promise<Page<StockHistoryEntry>> {
    const filters: SQL[] = [eq(inventoryMovements.storeId, storeId)];
    if (filter.variantId) {
      filters.push(eq(inventoryMovements.variantId, filter.variantId));
    }
    if (filter.productId) {
      filters.push(eq(productVariants.productId, filter.productId));
    }
    if (filter.type) filters.push(eq(inventoryMovements.type, filter.type));
    if (filter.from)
      filters.push(gte(inventoryMovements.createdAt, filter.from));
    if (filter.to) filters.push(lt(inventoryMovements.createdAt, filter.to));
    const where = and(...filters);

    const [{ total }] = await tx
      .select({ total: count() })
      .from(inventoryMovements)
      .innerJoin(
        productVariants,
        and(
          eq(productVariants.storeId, inventoryMovements.storeId),
          eq(productVariants.id, inventoryMovements.variantId),
        ),
      )
      .where(where);
    const rows = await tx
      .select({
        id: inventoryMovements.id,
        type: inventoryMovements.type,
        quantityDelta: inventoryMovements.quantityDelta,
        previousQuantity: inventoryMovements.previousQuantity,
        newQuantity: inventoryMovements.newQuantity,
        reason: inventoryMovements.reason,
        createdAt: inventoryMovements.createdAt,
        actorId: users.id,
        actorName: users.name,
        variantId: productVariants.id,
        sku: productVariants.sku,
        productId: products.id,
        productName: products.name,
      })
      .from(inventoryMovements)
      .innerJoin(
        productVariants,
        and(
          eq(productVariants.storeId, inventoryMovements.storeId),
          eq(productVariants.id, inventoryMovements.variantId),
        ),
      )
      .innerJoin(
        products,
        and(
          eq(products.storeId, productVariants.storeId),
          eq(products.id, productVariants.productId),
        ),
      )
      .innerJoin(users, eq(users.id, inventoryMovements.userId))
      .where(where)
      .orderBy(desc(inventoryMovements.createdAt), desc(inventoryMovements.id))
      .limit(filter.pageSize)
      .offset(pageOffset(filter));

    const items = rows.map((row) => ({
      id: row.id,
      type: row.type,
      quantityDelta: row.quantityDelta,
      previousQuantity: row.previousQuantity,
      newQuantity: row.newQuantity,
      reason: row.reason,
      createdAt: row.createdAt,
      actor: { id: row.actorId, name: row.actorName },
      variant: { id: row.variantId, sku: row.sku },
      product: { id: row.productId, name: row.productName },
    }));
    return { items, page: filter.page, pageSize: filter.pageSize, total };
  }
}
