import {
  pgTable,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  timestamp,
  unique,
  check,
  jsonb,
} from 'drizzle-orm/pg-core';
import { stores } from './stores.js';
import { sql } from 'drizzle-orm';

export interface SuggestedOptionGroup {
  name: string;
  kind: 'GENERIC' | 'SIZE_BR';
  values: string[];
}

export interface AttributeField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'boolean';
}

export const categories = pgTable(
  'categories',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    name: varchar('name', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 100 }).notNull(),
    description: text('description'),
    position: integer('position').default(0).notNull(),
    // Suggestions offered when creating a product in this category; the store
    // can change them.
    suggestedOptionGroups: jsonb('suggested_option_groups')
      .$type<SuggestedOptionGroup[]>()
      .default([])
      .notNull(),
    attributeFields: jsonb('attribute_fields')
      .$type<AttributeField[]>()
      .default([])
      .notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique('categories_store_id_uq').on(t.storeId, t.id),
    unique('categories_store_slug_uq').on(t.storeId, t.slug),
    check('categories_position_check', sql`${t.position} >= 0`),
  ],
);
