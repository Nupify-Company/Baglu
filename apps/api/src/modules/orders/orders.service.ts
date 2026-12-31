import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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
import { type Page, pageOffset } from '../../common/http/pagination.js';
import {
  orderItems,
  orderStatusHistory,
  orders,
  productVariants,
  products,
  storeOrderCounters,
  storeSettings,
  stores,
  users,
  variantOptions,
  productOptionGroups,
  productOptionValues,
} from '../../database/schema/index.js';
import { AuditService } from '../audit/audit.service.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { StockService } from '../catalog/stock/stock.service.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../tenancy/tenant-database.service.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import type {
  ChangeOrderStatusDto,
  CreateOrderDto,
  ListOrdersQueryDto,
  QuoteDto,
  OrderStatus,
} from './dto/order.dto.js';
import { DEDUCTS_STOCK_ON, canTransition } from './order-status.js';
import { buildWhatsappMessage, whatsappLink } from './whatsapp-message.js';

export const STORE_NOT_FOUND = 'Store not found';
export const ORDER_NOT_FOUND = 'Order not found';

export interface OrderItem {
  id: string;
  variantId: string;
  productName: string;
  sku: string | null;
  options: { groupName: string; value: string }[];
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
}

export interface OrderSummary {
  id: string;
  number: number;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  itemCount: number;
  createdAt: Date;
}

export interface OrderHistoryEntry {
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  changedBy: { id: string; name: string } | null;
  note: string | null;
  createdAt: Date;
}

export interface Order extends Omit<OrderSummary, 'itemCount'> {
  notes: string | null;
  couponCode: string | null;
  items: OrderItem[];
  history: OrderHistoryEntry[];
  updatedAt: Date;
}

export interface Quote {
  items: Pick<
    OrderItem,
    | 'variantId'
    | 'productName'
    | 'options'
    | 'quantity'
    | 'unitPriceCents'
    | 'totalCents'
  >[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  couponCode: string | null;
}

export interface PlacedOrder {
  number: number;
  status: OrderStatus;
  customerName: string;
  items: OrderItem[];
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  couponCode: string | null;
  createdAt: Date;
  whatsapp: {
    number: string | null;
    message: string;
    url: string | null;
  };
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly stock: StockService,
    private readonly coupons: CouponsService,
    private readonly audit: AuditService,
  ) {}

  // ---- public: the shopper places an order -------------------------------

  async place(slug: string, dto: CreateOrderDto): Promise<PlacedOrder> {
    const placed = await this.tenants.runPublic(slug, async (tx, storeId) => {
      const lines = this.mergeLines(dto.items);
      const resolved = await this.resolveItems(tx, storeId, lines);
      const subtotal = resolved.reduce((sum, item) => sum + item.totalCents, 0);

      const coupon = dto.couponCode
        ? await this.coupons.apply(tx, storeId, dto.couponCode, subtotal, {
            redeem: true,
          })
        : null;
      const discount = coupon?.discountCents ?? 0;

      const number = await this.nextNumber(tx, storeId);
      const [order] = await tx
        .insert(orders)
        .values({
          storeId,
          number,
          customerName: dto.customerName,
          customerPhone: dto.customerPhone,
          notes: dto.notes || null,
          subtotalCents: subtotal,
          discountCents: discount,
          totalCents: subtotal - discount,
          couponId: coupon?.id ?? null,
          couponCode: coupon?.code ?? null,
        })
        .returning();
      const items = await tx
        .insert(orderItems)
        .values(
          resolved.map((item) => ({ ...item, storeId, orderId: order!.id })),
        )
        .returning();
      await tx.insert(orderStatusHistory).values({
        storeId,
        orderId: order!.id,
        fromStatus: null,
        toStatus: 'NEW',
        changedBy: null,
      });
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

      const mapped = items.map((item) => this.toItem(item));
      const message = buildWhatsappMessage({
        storeName: store!.name,
        number,
        customerName: order!.customerName,
        items: mapped,
        subtotalCents: order!.subtotalCents,
        discountCents: order!.discountCents,
        totalCents: order!.totalCents,
        couponCode: order!.couponCode,
        notes: order!.notes,
      });
      const whatsappNumber = settings?.whatsappNumber ?? null;
      return {
        number,
        status: order!.status,
        customerName: order!.customerName,
        items: mapped,
        subtotalCents: order!.subtotalCents,
        discountCents: order!.discountCents,
        totalCents: order!.totalCents,
        couponCode: order!.couponCode,
        createdAt: order!.createdAt,
        whatsapp: {
          number: whatsappNumber,
          message,
          url: whatsappNumber ? whatsappLink(whatsappNumber, message) : null,
        },
      } satisfies PlacedOrder;
    });
    if (!placed) throw new NotFoundException(STORE_NOT_FOUND);
    return placed;
  }

  /** What the bag would cost, with the coupon applied but not used up. */
  async quote(slug: string, dto: QuoteDto): Promise<Quote> {
    const quote = await this.tenants.runPublic(slug, async (tx, storeId) => {
      const resolved = await this.resolveItems(
        tx,
        storeId,
        this.mergeLines(dto.items),
      );
      const subtotal = resolved.reduce((sum, item) => sum + item.totalCents, 0);
      const coupon = dto.couponCode
        ? await this.coupons.apply(tx, storeId, dto.couponCode, subtotal, {
            redeem: false,
          })
        : null;
      const discount = coupon?.discountCents ?? 0;
      return {
        items: resolved.map((item) => ({
          variantId: item.variantId,
          productName: item.productName,
          options: item.options,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          totalCents: item.totalCents,
        })),
        subtotalCents: subtotal,
        discountCents: discount,
        totalCents: subtotal - discount,
        couponCode: coupon?.code ?? null,
      };
    });
    if (!quote) throw new NotFoundException(STORE_NOT_FOUND);
    return quote;
  }

  // ---- panel -------------------------------------------------------------

  list(
    tenant: TenantContext,
    query: ListOrdersQueryDto,
  ): Promise<Page<OrderSummary>> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const filters: SQL[] = [eq(orders.storeId, tenant.storeId)];
      if (query.status) filters.push(eq(orders.status, query.status));
      if (query.from) filters.push(gte(orders.createdAt, query.from));
      if (query.to) filters.push(lt(orders.createdAt, query.to));
      if (query.q) {
        const text = query.q.replace(/^#/, '');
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
        .limit(query.pageSize)
        .offset(pageOffset(query));
      return {
        items: rows.map(({ order, itemCount }) => ({
          ...this.toSummary(order),
          itemCount,
        })),
        page: query.page,
        pageSize: query.pageSize,
        total,
      };
    });
  }

  get(tenant: TenantContext, id: string): Promise<Order> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const order = await this.load(tx, tenant.storeId, id);
      if (!order) throw new NotFoundException(ORDER_NOT_FOUND);
      return order;
    });
  }

  changeStatus(
    tenant: TenantContext,
    id: string,
    dto: ChangeOrderStatusDto,
  ): Promise<Order> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const [current] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.storeId, tenant.storeId), eq(orders.id, id)))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException(ORDER_NOT_FOUND);
      const from = current.status;
      const to = dto.status;
      if (!canTransition(from, to)) {
        throw new ConflictException(`An order ${from} cannot become ${to}`);
      }

      let stockDeducted = current.stockDeducted;
      if (to === DEDUCTS_STOCK_ON) {
        await this.moveStock(tx, tenant, current, 'OUT');
        stockDeducted = true;
      } else if (to === 'CANCELLED' && current.stockDeducted) {
        await this.moveStock(tx, tenant, current, 'RETURN');
        stockDeducted = false;
      }
      if (to === 'CANCELLED' && current.couponId) {
        await this.coupons.release(tx, tenant.storeId, current.couponId);
      }
      await tx
        .update(orders)
        .set({ status: to, stockDeducted, updatedAt: sql`now()` })
        .where(and(eq(orders.storeId, tenant.storeId), eq(orders.id, id)));
      await tx.insert(orderStatusHistory).values({
        storeId: tenant.storeId,
        orderId: id,
        fromStatus: from,
        toStatus: to,
        changedBy: tenant.userId,
        note: dto.note || null,
      });
      await this.audit.recordStoreUser(
        tx,
        tenant,
        'order.status',
        { type: 'order', id },
        { number: current.number, from, to },
      );
      return (await this.load(tx, tenant.storeId, id))!;
    });
  }

  // ---- internals ---------------------------------------------------------

  /** Units of the same variant sent twice become one line. */
  private mergeLines(items: CreateOrderDto['items']) {
    const merged = new Map<string, number>();
    for (const item of items) {
      merged.set(
        item.variantId,
        (merged.get(item.variantId) ?? 0) + item.quantity,
      );
    }
    return [...merged].map(([variantId, quantity]) => ({
      variantId,
      quantity,
    }));
  }

  /** Prices come from the catalog at this moment, never from the request. */
  private async resolveItems(
    tx: TenantTransaction,
    storeId: string,
    lines: { variantId: string; quantity: number }[],
  ) {
    const rows = await tx
      .select({
        variantId: productVariants.id,
        sku: productVariants.sku,
        stock: productVariants.stockQuantity,
        override: productVariants.priceOverrideCents,
        price: products.priceCents,
        onRequest: products.priceOnRequest,
        name: products.name,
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
          inArray(
            productVariants.id,
            lines.map((line) => line.variantId),
          ),
          eq(productVariants.isActive, true),
          eq(products.status, 'ACTIVE'),
          isNull(products.deletedAt),
        ),
      );
    const byId = new Map(rows.map((row) => [row.variantId, row]));
    const labels = await this.optionLabels(
      tx,
      storeId,
      rows.map((row) => row.variantId),
    );

    return lines.map((line) => {
      const row = byId.get(line.variantId);
      if (!row) {
        throw new BadRequestException(
          'An item is not available. Refresh the page and try again.',
        );
      }
      const unitPrice = row.override ?? row.price;
      if (row.onRequest || unitPrice === null) {
        throw new ConflictException(
          `${row.name} is sold on request and cannot be ordered online`,
        );
      }
      if (row.stock < line.quantity) {
        throw new ConflictException(
          `Only ${row.stock} unit(s) of ${row.name} available`,
        );
      }
      return {
        variantId: row.variantId,
        productName: row.name,
        sku: row.sku,
        options: labels.get(row.variantId) ?? [],
        quantity: line.quantity,
        unitPriceCents: unitPrice,
        totalCents: unitPrice * line.quantity,
      };
    });
  }

  private async optionLabels(
    tx: TenantTransaction,
    storeId: string,
    variantIds: string[],
  ) {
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

  private async nextNumber(tx: TenantTransaction, storeId: string) {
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

  /** Variants are locked in a fixed order, so two orders never deadlock. */
  private async moveStock(
    tx: TenantTransaction,
    tenant: TenantContext,
    order: typeof orders.$inferSelect,
    type: 'OUT' | 'RETURN',
  ) {
    const items = await tx
      .select({
        variantId: orderItems.variantId,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .where(
        and(
          eq(orderItems.storeId, tenant.storeId),
          eq(orderItems.orderId, order.id),
        ),
      )
      .orderBy(asc(orderItems.variantId));
    for (const item of items) {
      await this.stock.apply(tx, tenant, {
        variantId: item.variantId,
        type,
        quantity: item.quantity,
        reason:
          type === 'OUT'
            ? `Pedido #${order.number}`
            : `Pedido #${order.number} cancelado`,
      });
    }
  }

  private async load(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<Order | null> {
    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.storeId, storeId), eq(orders.id, id)))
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
      ...this.toSummary(order),
      notes: order.notes,
      couponCode: order.couponCode,
      updatedAt: order.updatedAt,
      items: items.map((item) => this.toItem(item)),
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

  private toSummary(
    order: typeof orders.$inferSelect,
  ): Omit<OrderSummary, 'itemCount'> {
    return {
      id: order.id,
      number: order.number,
      status: order.status,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      subtotalCents: order.subtotalCents,
      discountCents: order.discountCents,
      totalCents: order.totalCents,
      createdAt: order.createdAt,
    };
  }

  private toItem(item: typeof orderItems.$inferSelect): OrderItem {
    return {
      id: item.id,
      variantId: item.variantId,
      productName: item.productName,
      sku: item.sku,
      options: item.options,
      quantity: item.quantity,
      unitPriceCents: item.unitPriceCents,
      totalCents: item.totalCents,
    };
  }
}
