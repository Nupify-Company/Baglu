import { Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { pageOffset, type Page } from '../../../common/http/pagination.js';
import {
  orderItems,
  orderStatusHistory,
  orders,
  productOptionGroups,
  productOptionValues,
  productVariants,
  products,
  storeOrderCounters,
  storeSettings,
  stores,
  users,
  variantOptions,
} from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import type { OrderStatus } from '../dto/order.dto.js';
import {
  type NewOrder,
  type NewOrderItem,
  type OrderCounts,
  type Order,
  type OrderFilter,
  type OrderItem,
  type OrderRecord,
  OrdersRepository,
  type OrderSummary,
  type PurchasableVariant,
} from './orders.repository.js';

const toSummary = (
  order: typeof orders.$inferSelect,
): Omit<OrderSummary, 'itemCount'> => ({
  id: order.id,
  number: order.number,
  status: order.status,
  customerName: order.customerName,
  customerPhone: order.customerPhone,
  subtotalCents: order.subtotalCents,
  discountCents: order.discountCents,
  totalCents: order.totalCents,
  createdAt: order.createdAt,
});

const toItem = (item: typeof orderItems.$inferSelect): OrderItem => ({
  id: item.id,
  variantId: item.variantId,
  productName: item.productName,
  sku: item.sku,
  options: item.options,
  quantity: item.quantity,
  unitPriceCents: item.unitPriceCents,
  totalCents: item.totalCents,
});

const toRecord = (order: typeof orders.$inferSelect): OrderRecord => ({
  ...toSummary(order),
  notes: order.notes,
  couponId: order.couponId,
  couponCode: order.couponCode,
  stockDeducted: order.stockDeducted,
  updatedAt: order.updatedAt,
});

const orderOf = (storeId: string, id: string) =>
  and(eq(orders.storeId, storeId), eq(orders.id, id));

@Injectable()
export class DrizzleOrdersRepository extends OrdersRepository {
  findPurchasable(
    tx: TenantTransaction,
    storeId: string,
    variantIds: string[],
  ): Promise<PurchasableVariant[]> {
    return tx
      .select({
        variantId: productVariants.id,
        sku: productVariants.sku,
        stock: productVariants.stockQuantity,
        priceOverrideCents: productVariants.priceOverrideCents,
        priceCents: products.priceCents,
        priceOnRequest: products.priceOnRequest,
        productName: products.name,
      })
      .from(productVariants)
      .innerJoin(
        products,
        and(
          eq(products.storeId, productVariants.storeId),
          eq(products.id, productVariants.productId),
        ),
      )
      .where(
        and(
          eq(productVariants.storeId, storeId),
          inArray(productVariants.id, variantIds),
          eq(productVariants.isActive, true),
          eq(products.status, 'ACTIVE'),
          isNull(products.deletedAt),
        ),
      );
  }

  async optionLabels(
    tx: TenantTransaction,
    storeId: string,
    variantIds: string[],
  ): Promise<Map<string, { groupName: string; value: string }[]>> {
    const labels = new Map<string, { groupName: string; value: string }[]>();
    if (variantIds.length === 0) return labels;
    const rows = await tx
      .select({
        variantId: variantOptions.variantId,
        groupName: productOptionGroups.name,
        value: productOptionValues.value,
      })
      .from(variantOptions)
      .innerJoin(
        productOptionGroups,
        and(
          eq(productOptionGroups.storeId, variantOptions.storeId),
          eq(productOptionGroups.id, variantOptions.groupId),
        ),
      )
      .innerJoin(
        productOptionValues,
        and(
          eq(productOptionValues.storeId, variantOptions.storeId),
          eq(productOptionValues.id, variantOptions.optionValueId),
        ),
      )
      .where(
        and(
          eq(variantOptions.storeId, storeId),
          inArray(variantOptions.variantId, variantIds),
        ),
      )
      .orderBy(asc(productOptionGroups.position));
    for (const row of rows) {
      labels.set(row.variantId, [
        ...(labels.get(row.variantId) ?? []),
        { groupName: row.groupName, value: row.value },
      ]);
    }
    return labels;
  }

  async nextNumber(tx: TenantTransaction, storeId: string): Promise<number> {
    const [counter] = await tx
      .insert(storeOrderCounters)
      .values({ storeId, lastNumber: 1 })
      .onConflictDoUpdate({
        target: storeOrderCounters.storeId,
        set: { lastNumber: sql`${storeOrderCounters.lastNumber} + 1` },
      })
      .returning({ number: storeOrderCounters.lastNumber });
    return counter!.number;
  }

  async create(
    tx: TenantTransaction,
    storeId: string,
    data: NewOrder,
  ): Promise<OrderRecord> {
    const [order] = await tx
      .insert(orders)
      .values({ storeId, ...data })
      .returning();
    return toRecord(order!);
  }

  async addItems(
    tx: TenantTransaction,
    storeId: string,
    orderId: string,
    items: NewOrderItem[],
  ): Promise<OrderItem[]> {
    const rows = await tx
      .insert(orderItems)
      .values(items.map((item) => ({ ...item, storeId, orderId })))
      .returning();
    return rows.map(toItem);
  }

  async addHistory(
    tx: TenantTransaction,
    storeId: string,
    entry: {
      orderId: string;
      fromStatus: OrderStatus | null;
      toStatus: OrderStatus;
      changedBy: string | null;
      note?: string | null;
    },
  ): Promise<void> {
    await tx.insert(orderStatusHistory).values({ storeId, ...entry });
  }

  async storeContact(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<{ name: string; whatsappNumber: string | null }> {
    const [store] = await tx
      .select({ name: stores.name })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    const [settings] = await tx
      .select({ whatsappNumber: storeSettings.whatsappNumber })
      .from(storeSettings)
      .where(eq(storeSettings.storeId, storeId))
      .limit(1);
    return {
      name: store!.name,
      whatsappNumber: settings?.whatsappNumber ?? null,
    };
  }

  async list(
    tx: TenantTransaction,
    storeId: string,
    filter: OrderFilter,
  ): Promise<Page<OrderSummary>> {
    const filters: SQL[] = [eq(orders.storeId, storeId)];
    if (filter.status) filters.push(eq(orders.status, filter.status));
    if (filter.from) filters.push(gte(orders.createdAt, filter.from));
    if (filter.to) filters.push(lt(orders.createdAt, filter.to));
    if (filter.q) {
      const text = filter.q.replace(/^#/, '');
      const like = `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      const byNumber = /^\d{1,9}$/.test(text)
        ? eq(orders.number, Number(text))
        : undefined;
      filters.push(or(ilike(orders.customerName, like), byNumber)!);
    }
    const where = and(...filters);
    const [{ total }] = await tx
      .select({ total: count() })
      .from(orders)
      .where(where);
    const rows = await tx
      .select({
        order: orders,
        itemCount: sql<number>`(SELECT coalesce(sum(i.quantity), 0)::int FROM order_items i WHERE i.store_id = "orders"."store_id" AND i.order_id = "orders"."id")`,
      })
      .from(orders)
      .where(where)
      .orderBy(desc(orders.createdAt), desc(orders.number))
      .limit(filter.pageSize)
      .offset(pageOffset(filter));
    return {
      items: rows.map(({ order, itemCount }) => ({
        ...toSummary(order),
        itemCount,
      })),
      page: filter.page,
      pageSize: filter.pageSize,
      total,
    };
  }

  async counts(tx: TenantTransaction, storeId: string): Promise<OrderCounts> {
    const rows = await tx
      .select({
        status: orders.status,
        n: count(),
        latest: sql<Date | null>`max(${orders.createdAt})`.mapWith(
          orders.createdAt,
        ),
      })
      .from(orders)
      .where(eq(orders.storeId, storeId))
      .groupBy(orders.status);
    return {
      byStatus: Object.fromEntries(rows.map((row) => [row.status, row.n])),
      latestNewAt: rows.find((row) => row.status === 'NEW')?.latest ?? null,
    };
  }

  async findDetail(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<Order | null> {
    const [order] = await tx
      .select()
      .from(orders)
      .where(orderOf(storeId, id))
      .limit(1);
    if (!order) return null;
    const items = await tx
      .select()
      .from(orderItems)
      .where(and(eq(orderItems.storeId, storeId), eq(orderItems.orderId, id)))
      .orderBy(asc(orderItems.productName), asc(orderItems.id));
    const history = await tx
      .select({
        fromStatus: orderStatusHistory.fromStatus,
        toStatus: orderStatusHistory.toStatus,
        note: orderStatusHistory.note,
        createdAt: orderStatusHistory.createdAt,
        userId: users.id,
        userName: users.name,
      })
      .from(orderStatusHistory)
      .leftJoin(users, eq(users.id, orderStatusHistory.changedBy))
      .where(
        and(
          eq(orderStatusHistory.storeId, storeId),
          eq(orderStatusHistory.orderId, id),
        ),
      )
      .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id));
    return {
      ...toSummary(order),
      notes: order.notes,
      couponCode: order.couponCode,
      updatedAt: order.updatedAt,
      items: items.map(toItem),
      history: history.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        note: entry.note,
        createdAt: entry.createdAt,
        changedBy: entry.userId
          ? { id: entry.userId, name: entry.userName! }
          : null,
      })),
    };
  }

  async findForUpdate(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<OrderRecord | undefined> {
    const [order] = await tx
      .select()
      .from(orders)
      .where(orderOf(storeId, id))
      .for('update')
      .limit(1);
    return order && toRecord(order);
  }

  linesToMove(
    tx: TenantTransaction,
    storeId: string,
    orderId: string,
  ): Promise<{ variantId: string; quantity: number }[]> {
    return tx
      .select({
        variantId: orderItems.variantId,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .where(
        and(eq(orderItems.storeId, storeId), eq(orderItems.orderId, orderId)),
      )
      .orderBy(asc(orderItems.variantId));
  }

  async setStatus(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    status: OrderStatus,
    stockDeducted: boolean,
  ): Promise<void> {
    await tx
      .update(orders)
      .set({ status, stockDeducted, updatedAt: sql`now()` })
      .where(orderOf(storeId, id));
  }
}
