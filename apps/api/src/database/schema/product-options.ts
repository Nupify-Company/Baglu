import {
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { optionKind } from './enums.js';
import { productVariants } from './product-variants.js';
import { products } from './products.js';
import { stores } from './stores.js';

// A product's option groups (size, color, voltage, volume...).
export const productOptionGroups = pgTable(
  'product_option_groups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    productId: uuid('product_id').notNull(),
    name: varchar('name', { length: 60 }).notNull(),
    kind: optionKind('kind').default('GENERIC').notNull(),
    position: integer('position').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    foreignKey({
      name: 'option_groups_product_fk',
      columns: [t.storeId, t.productId],
      foreignColumns: [products.storeId, products.id],
    }),
    unique('option_groups_store_id_uq').on(t.storeId, t.id),
    uniqueIndex('option_groups_product_name_uq').on(
      t.storeId,
      t.productId,
      sql`lower(${t.name})`,
    ),
    check('option_groups_position_check', sql`${t.position} >= 0`),
  ],
);

// The values a group offers (P, M, G / 110V, 220V / 50 ml, 100 ml).
export const productOptionValues = pgTable(
  'product_option_values',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    groupId: uuid('group_id').notNull(),
    value: varchar('value', { length: 60 }).notNull(),
    position: integer('position').default(0).notNull(),
  },
  (t) => [
    foreignKey({
      name: 'option_values_group_fk',
      columns: [t.storeId, t.groupId],
      foreignColumns: [productOptionGroups.storeId, productOptionGroups.id],
    }),
    unique('option_values_group_id_uq').on(t.storeId, t.groupId, t.id),
    uniqueIndex('option_values_group_value_uq').on(
      t.storeId,
      t.groupId,
      sql`lower(${t.value})`,
    ),
    check('option_values_position_check', sql`${t.position} >= 0`),
  ],
);

// Which value of each group a variant takes. One value per group per variant.
export const variantOptions = pgTable(
  'variant_options',
  {
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    variantId: uuid('variant_id').notNull(),
    groupId: uuid('group_id').notNull(),
    optionValueId: uuid('option_value_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.storeId, t.variantId, t.groupId] }),
    foreignKey({
      name: 'variant_options_variant_fk',
      columns: [t.storeId, t.variantId],
      foreignColumns: [productVariants.storeId, productVariants.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'variant_options_value_fk',
      columns: [t.storeId, t.groupId, t.optionValueId],
      foreignColumns: [
        productOptionValues.storeId,
        productOptionValues.groupId,
        productOptionValues.id,
      ],
    }),
  ],
);
