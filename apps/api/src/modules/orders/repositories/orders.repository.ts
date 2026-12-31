import type { Page } from '../../../common/http/pagination.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import type { OrderStatus } from '../dto/order.dto.js';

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

/** The order row itself, without its items and history. */
export interface OrderRecord {
  id: string;
  number: number;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  notes: string | null;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  couponId: string | null;
  couponCode: string | null;
  stockDeducted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewOrder {
  number: number;
  customerName: string;
  customerPhone: string;
  notes: string | null;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  couponId: string | null;
  couponCode: string | null;
}

export type NewOrderItem = Omit<OrderItem, 'id'>;

/** A variant as it can be bought right now. */
export interface PurchasableVariant {
  variantId: string;
  sku: string | null;
  stock: number;
  priceOverrideCents: number | null;
  priceCents: number | null;
  priceOnRequest: boolean;
  productName: string;
}

export interface OrderFilter {
  status?: OrderStatus;
  from?: Date;
  to?: Date;
  /** Part of the customer name, or an order number. */
  q?: string;
  page: number;
  pageSize: number;
}

/** How many orders wait in each status, and when the newest NEW one arrived. */
export interface OrderCounts {
  byStatus: Partial<Record<OrderStatus, number>>;
  latestNewAt: Date | null;
}

/** Orders placed by shoppers and followed up in the panel. */
export abstract class OrdersRepository {
  /** Only active variants of active, not-deleted products. */
  abstract findPurchasable(
    tx: TenantTransaction,
    storeId: string,
    variantIds: string[],
  ): Promise<PurchasableVariant[]>;

  /** The options of each variant, such as Size: M. */
  abstract optionLabels(
    tx: TenantTransaction,
    storeId: string,
    variantIds: string[],
  ): Promise<Map<string, { groupName: string; value: string }[]>>;

  /** The next order number of the store, counting from 1 without gaps. */
  abstract nextNumber(tx: TenantTransaction, storeId: string): Promise<number>;

  abstract create(
    tx: TenantTransaction,
    storeId: string,
    data: NewOrder,
  ): Promise<OrderRecord>;

  abstract addItems(
    tx: TenantTransaction,
    storeId: string,
    orderId: string,
    items: NewOrderItem[],
  ): Promise<OrderItem[]>;

  abstract addHistory(
    tx: TenantTransaction,
    storeId: string,
    entry: {
      orderId: string;
      fromStatus: OrderStatus | null;
      toStatus: OrderStatus;
      changedBy: string | null;
      note?: string | null;
    },
  ): Promise<void>;

  abstract storeContact(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<{ name: string; whatsappNumber: string | null }>;

  abstract list(
    tx: TenantTransaction,
    storeId: string,
    filter: OrderFilter,
  ): Promise<Page<OrderSummary>>;

  abstract counts(tx: TenantTransaction, storeId: string): Promise<OrderCounts>;

  /** The order with its items and history. */
  abstract findDetail(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<Order | null>;

  /** Locks the order row until the transaction ends. */
  abstract findForUpdate(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<OrderRecord | undefined>;

  /** Quantity per variant, ordered by variant id. */
  abstract linesToMove(
    tx: TenantTransaction,
    storeId: string,
    orderId: string,
  ): Promise<{ variantId: string; quantity: number }[]>;

  abstract setStatus(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    status: OrderStatus,
    stockDeducted: boolean,
  ): Promise<void>;
}
