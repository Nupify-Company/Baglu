import {
  boolean,
  check,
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
import { sql } from 'drizzle-orm';
import { productCondition, productStatus } from './enums.js';
import { stores } from './stores.js';

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    name: varchar('name', { length: 200 }).notNull(),
    slug: varchar('slug', { length: 200 }).notNull(),
    description: text('description'),
    brand: varchar('brand', { length: 100 }),
    // Base SKU of the product; each variant may carry its own.
    sku: varchar('sku', { length: 100 }),
    condition: productCondition('condition').default('NEW').notNull(),
    warranty: varchar('warranty', { length: 200 }),
    // Prices are integer cents. A product sold "on request" has no price.
    priceCents: integer('price_cents'),
    priceOnRequest: boolean('price_on_request').default(false).notNull(),
    compareAtPriceCents: integer('compare_at_price_cents'),
    // Free fields (technical specs, olfactory notes, material...) defined by
    // the store's category model.
    attributes: jsonb('attributes')
      .$type<Record<string, string | number | boolean>>()
      .default({})
      .notNull(),
    status: productStatus('status').default('DRAFT').notNull(),
    isFeatured: boolean('is_featured').default(false).notNull(),
    // Set by the platform team when it takes a product down. While set, the
    // store cannot publish it again.
    moderationHold: boolean('moderation_hold').default(false).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique('products_store_id_uq').on(t.storeId, t.id),
    unique('products_store_slug_uq').on(t.storeId, t.slug),
    unique('products_store_sku_uq').on(t.storeId, t.sku),
    index('products_store_status_idx').on(t.storeId, t.status),
    check(
      'products_price_check',
      sql`(${t.priceOnRequest} AND ${t.priceCents} IS NULL AND ${t.compareAtPriceCents} IS NULL) OR (NOT ${t.priceOnRequest} AND ${t.priceCents} IS NOT NULL AND ${t.priceCents} >= 0 AND (${t.compareAtPriceCents} IS NULL OR ${t.compareAtPriceCents} >= ${t.priceCents}))`,
    ),
  ],
);
