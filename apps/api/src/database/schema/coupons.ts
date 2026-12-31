import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { couponType } from './enums.js';
import { stores } from './stores.js';

export const coupons = pgTable(
  'coupons',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    // Upper case, unique within the store.
    code: varchar('code', { length: 40 }).notNull(),
    type: couponType('type').notNull(),
    // PERCENT: 1 to 100. FIXED: an amount in cents.
    value: integer('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    // Null means unlimited.
    maxUses: integer('max_uses'),
    usedCount: integer('used_count').default(0).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    unique('coupons_store_id_unique').on(t.storeId, t.id),
    unique('coupons_store_code_unique').on(t.storeId, t.code),
    index('coupons_store_idx').on(t.storeId, t.isActive),
    check(
      'coupons_value_check',
      sql`(${t.type} = 'PERCENT' AND ${t.value} BETWEEN 1 AND 100) OR (${t.type} = 'FIXED' AND ${t.value} > 0)`,
    ),
    check(
      'coupons_usage_check',
      sql`${t.usedCount} >= 0 AND (${t.maxUses} IS NULL OR (${t.maxUses} > 0 AND ${t.usedCount} <= ${t.maxUses}))`,
    ),
  ],
);
