import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, lt, type SQL } from 'drizzle-orm';
import { type Page, pageOffset } from '../../../common/http/pagination.js';
import {
  inventoryMovements,
  productVariants,
  products,
  users,
} from '../../../database/schema/index.js';
import { TenantDatabase } from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import type { ListStockMovementsQueryDto } from './dto/stock-history.dto.js';
import type { MovementType } from './stock.service.js';

export interface StockHistoryEntry {
  id: string;
  type: MovementType;
  quantityDelta: number;
  previousQuantity: number;
  newQuantity: number;
  reason: string | null;
  createdAt: Date;
  actor: { id: string; name: string };
  variant: { id: string; sku: string | null };
  product: { id: string; name: string };
}

@Injectable()
export class StockHistoryService {
  constructor(private readonly tenants: TenantDatabase) {}

  /** Newest first. Movements are never edited or removed, so this is the audit trail. */
  list(
    tenant: TenantContext,
    query: ListStockMovementsQueryDto,
  ): Promise<Page<StockHistoryEntry>> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const filters: SQL[] = [eq(inventoryMovements.storeId, tenant.storeId)];
      if (query.variantId) {
        filters.push(eq(inventoryMovements.variantId, query.variantId));
      }
      if (query.productId) {
        filters.push(eq(productVariants.productId, query.productId));
      }
      if (query.type) filters.push(eq(inventoryMovements.type, query.type));
      if (query.from)
        filters.push(gte(inventoryMovements.createdAt, query.from));
      if (query.to) filters.push(lt(inventoryMovements.createdAt, query.to));
      const where = and(...filters);

      const joined = tx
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
        .where(where);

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
      const rows = await joined
        .orderBy(
          desc(inventoryMovements.createdAt),
          desc(inventoryMovements.id),
        )
        .limit(query.pageSize)
        .offset(pageOffset(query));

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
      return { items, page: query.page, pageSize: query.pageSize, total };
    });
  }
}
