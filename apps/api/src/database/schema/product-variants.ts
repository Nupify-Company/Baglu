import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { products } from './products.js';
import { stores } from './stores.js';

export const productVariants = pgTable(
  'product_variants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    productId: uuid('product_id').notNull(),
    sku: varchar('sku', { length: 100 }),
    // Sorted ids of the option values that define this variant, joined by
    // commas. Empty for a product without options. Unique per product, so a
    // combination of options exists only once.
    combinationKey: text('combination_key').default('').notNull(),
    stockQuantity: integer('stock_quantity').default(0).notNull(),
    priceOverrideCents: integer('price_override_cents'),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      name: 'variants_product_fk',
      columns: [t.storeId, t.productId],
      foreignColumns: [products.storeId, products.id],
    }),
    unique('variants_store_id_uq').on(t.storeId, t.id),
    unique('variants_product_combination_uq').on(
      t.storeId,
      t.productId,
      t.combinationKey,
    ),
    unique('variants_store_sku_uq').on(t.storeId, t.sku),
    check('variants_stock_check', sql`${t.stockQuantity} >= 0`),
    check(
      'variants_price_check',
      sql`${t.priceOverrideCents} IS NULL OR ${t.priceOverrideCents} >= 0`,
    ),
  ],
);
