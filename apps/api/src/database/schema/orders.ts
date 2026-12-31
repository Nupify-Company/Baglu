import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { coupons } from './coupons.js';
import { orderStatus } from './enums.js';
import { productVariants } from './product-variants.js';
import { stores } from './stores.js';
import { users } from './users.js';

/** Last order number handed out per store; incremented atomically. */
export const storeOrderCounters = pgTable('store_order_counters', {
  storeId: uuid('store_id')
    .primaryKey()
    .references(() => stores.id),
  lastNumber: integer('last_number').default(0).notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    // Sequential per store, starting at 1.
    number: integer('number').notNull(),
    status: orderStatus('status').default('NEW').notNull(),
    customerName: varchar('customer_name', { length: 120 }).notNull(),
    customerPhone: varchar('customer_phone', { length: 20 }).notNull(),
    notes: text('notes'),
    // Sum of the items, at the prices of the moment of purchase.
    subtotalCents: integer('subtotal_cents').notNull(),
    discountCents: integer('discount_cents').default(0).notNull(),
    totalCents: integer('total_cents').notNull(),
    // The coupon used, and its code as it was written at the time.
    couponId: uuid('coupon_id'),
    couponCode: varchar('coupon_code', { length: 40 }),
    // True while the order holds units taken from stock, so a cancellation
    // knows whether there is anything to give back.
    stockDeducted: boolean('stock_deducted').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique('orders_store_id_unique').on(t.storeId, t.id),
    unique('orders_store_number_unique').on(t.storeId, t.number),
    foreignKey({
      name: 'orders_coupon_fk',
      columns: [t.storeId, t.couponId],
      foreignColumns: [coupons.storeId, coupons.id],
    }),
    index('orders_store_status_idx').on(t.storeId, t.status, t.createdAt),
    check(
      'orders_amounts_check',
      sql`${t.subtotalCents} >= 0 AND ${t.discountCents} >= 0 AND ${t.discountCents} <= ${t.subtotalCents} AND ${t.totalCents} = ${t.subtotalCents} - ${t.discountCents}`,
    ),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    orderId: uuid('order_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    // Snapshots: what the shopper saw, whatever happens to the product later.
    productName: varchar('product_name', { length: 200 }).notNull(),
    sku: varchar('sku', { length: 100 }),
    options: jsonb('options')
      .$type<{ groupName: string; value: string }[]>()
      .default([])
      .notNull(),
    quantity: integer('quantity').notNull(),
    unitPriceCents: integer('unit_price_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
  },
  (t) => [
    foreignKey({
      name: 'order_items_order_fk',
      columns: [t.storeId, t.orderId],
      foreignColumns: [orders.storeId, orders.id],
    }),
    foreignKey({
      name: 'order_items_variant_fk',
      columns: [t.storeId, t.variantId],
      foreignColumns: [productVariants.storeId, productVariants.id],
    }),
    index('order_items_order_idx').on(t.storeId, t.orderId),
    index('order_items_variant_idx').on(t.storeId, t.variantId),
    check(
      'order_items_amounts_check',
      sql`${t.quantity} > 0 AND ${t.unitPriceCents} >= 0 AND ${t.totalCents} = ${t.quantity} * ${t.unitPriceCents}`,
    ),
  ],
);

/** Append-only: who moved an order to which status, and when. */
export const orderStatusHistory = pgTable(
  'order_status_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    orderId: uuid('order_id').notNull(),
    fromStatus: orderStatus('from_status'),
    toStatus: orderStatus('to_status').notNull(),
    // Null for the order the shopper placed.
    changedBy: uuid('changed_by').references(() => users.id),
    note: varchar('note', { length: 500 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      name: 'order_history_order_fk',
      columns: [t.storeId, t.orderId],
      foreignColumns: [orders.storeId, orders.id],
    }),
    index('order_history_order_idx').on(t.storeId, t.orderId, t.createdAt),
  ],
);
