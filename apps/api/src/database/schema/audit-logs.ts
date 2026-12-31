import {
  index,
  jsonb,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Who did what, to what, in which store. Rows are only ever added: the
 * database refuses UPDATE, DELETE and TRUNCATE. `store_id` is not a foreign
 * key on purpose, so the record outlives anything that happens to the store.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    actorType: varchar('actor_type', { length: 20 }).notNull(),
    actorId: uuid('actor_id'),
    // Name or e-mail as it was then.
    actorLabel: varchar('actor_label', { length: 255 }),
    storeId: uuid('store_id'),
    action: varchar('action', { length: 80 }).notNull(),
    targetType: varchar('target_type', { length: 40 }),
    targetId: varchar('target_id', { length: 64 }),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .default({})
      .notNull(),
  },
  (t) => [
    index('audit_logs_store_idx').on(t.storeId, t.occurredAt),
    index('audit_logs_actor_idx').on(t.actorId, t.occurredAt),
    index('audit_logs_time_idx').on(t.occurredAt),
  ],
);
