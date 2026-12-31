import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Page } from '../../common/http/pagination.js';
import { AuditService } from '../audit/audit.service.js';
import { CouponsService } from '../coupons/coupons.service.js';
import { StockService } from '../catalog/stock/stock.service.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../tenancy/tenant-database.service.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import {
  type ChangeOrderStatusDto,
  type CreateOrderDto,
  type ListOrdersQueryDto,
  type QuoteDto,
  ORDER_STATUSES,
  type OrderStatus,
} from './dto/order.dto.js';
import {
  type NewOrderItem,
  type Order,
  type OrderHistoryEntry,
  type OrderItem,
  OrdersRepository,
  type OrderSummary,
} from './repositories/orders.repository.js';
import { DEDUCTS_STOCK_ON, canTransition } from './order-status.js';
import { buildWhatsappMessage, whatsappLink } from './whatsapp-message.js';

export type { Order, OrderHistoryEntry, OrderItem, OrderSummary };

export const STORE_NOT_FOUND = 'Store not found';
export const ORDER_NOT_FOUND = 'Order not found';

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
    private readonly orders: OrdersRepository,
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

      const number = await this.orders.nextNumber(tx, storeId);
      const order = await this.orders.create(tx, storeId, {
        number,
        customerName: dto.customerName,
        customerPhone: dto.customerPhone,
        notes: dto.notes || null,
        subtotalCents: subtotal,
        discountCents: discount,
        totalCents: subtotal - discount,
        couponId: coupon?.id ?? null,
        couponCode: coupon?.code ?? null,
      });
      const mapped = await this.orders.addItems(
        tx,
        storeId,
        order.id,
        resolved,
      );
      await this.orders.addHistory(tx, storeId, {
        orderId: order.id,
        fromStatus: null,
        toStatus: 'NEW',
        changedBy: null,
      });
      const store = await this.orders.storeContact(tx, storeId);

      const message = buildWhatsappMessage({
        storeName: store.name,
        number,
        customerName: order.customerName,
        items: mapped,
        subtotalCents: order.subtotalCents,
        discountCents: order.discountCents,
        totalCents: order.totalCents,
        couponCode: order.couponCode,
        notes: order.notes,
      });
      const whatsappNumber = store.whatsappNumber;
      return {
        number,
        status: order.status,
        customerName: order.customerName,
        items: mapped,
        subtotalCents: order.subtotalCents,
        discountCents: order.discountCents,
        totalCents: order.totalCents,
        couponCode: order.couponCode,
        createdAt: order.createdAt,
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

  /** For the badge in the panel: what is waiting, without loading the orders. */
  async summary(tenant: TenantContext): Promise<{
    new: number;
    latestNewAt: Date | null;
    byStatus: Record<OrderStatus, number>;
  }> {
    const counts = await this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.orders.counts(tx, tenant.storeId),
    );
    const byStatus = Object.fromEntries(
      ORDER_STATUSES.map((status) => [status, counts.byStatus[status] ?? 0]),
    ) as Record<OrderStatus, number>;
    return { new: byStatus.NEW, latestNewAt: counts.latestNewAt, byStatus };
  }

  list(
    tenant: TenantContext,
    query: ListOrdersQueryDto,
  ): Promise<Page<OrderSummary>> {
    return this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.orders.list(tx, tenant.storeId, query),
    );
  }

  get(tenant: TenantContext, id: string): Promise<Order> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const order = await this.orders.findDetail(tx, tenant.storeId, id);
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
      const current = await this.orders.findForUpdate(tx, tenant.storeId, id);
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
      await this.orders.setStatus(tx, tenant.storeId, id, to, stockDeducted);
      await this.orders.addHistory(tx, tenant.storeId, {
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
      return (await this.orders.findDetail(tx, tenant.storeId, id))!;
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
  ): Promise<NewOrderItem[]> {
    const rows = await this.orders.findPurchasable(
      tx,
      storeId,
      lines.map((line) => line.variantId),
    );
    const byId = new Map(rows.map((row) => [row.variantId, row]));
    const labels = await this.orders.optionLabels(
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
      const unitPrice = row.priceOverrideCents ?? row.priceCents;
      if (row.priceOnRequest || unitPrice === null) {
        throw new ConflictException(
          `${row.productName} is sold on request and cannot be ordered online`,
        );
      }
      if (row.stock < line.quantity) {
        throw new ConflictException(
          `Only ${row.stock} unit(s) of ${row.productName} available`,
        );
      }
      return {
        variantId: row.variantId,
        productName: row.productName,
        sku: row.sku,
        options: labels.get(row.variantId) ?? [],
        quantity: line.quantity,
        unitPriceCents: unitPrice,
        totalCents: unitPrice * line.quantity,
      };
    });
  }

  /** Variants are locked in a fixed order, so two orders never deadlock. */
  private async moveStock(
    tx: TenantTransaction,
    tenant: TenantContext,
    order: { id: string; number: number },
    type: 'OUT' | 'RETURN',
  ) {
    const lines = await this.orders.linesToMove(tx, tenant.storeId, order.id);
    for (const item of lines) {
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
}
