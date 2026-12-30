import { index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users.js';

// Opaque tokens are never stored: only their SHA-256 digests are.
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessTokenHash: varchar('access_token_hash', { length: 64 })
      .notNull()
      .unique(),
    accessExpiresAt: timestamp('access_expires_at', {
      withTimezone: true,
    }).notNull(),
    refreshTokenHash: varchar('refresh_token_hash', { length: 64 })
      .notNull()
      .unique(),
    // Digest of the refresh token that was just replaced. Presenting it again
    // means the token was stolen or replayed, and the session is revoked.
    previousRefreshTokenHash: varchar('previous_refresh_token_hash', {
      length: 64,
    }),
    refreshExpiresAt: timestamp('refresh_expires_at', {
      withTimezone: true,
    }).notNull(),
    // Hard ceiling: a session cannot be renewed past this moment.
    absoluteExpiresAt: timestamp('absolute_expires_at', {
      withTimezone: true,
    }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    userAgent: varchar('user_agent', { length: 255 }),
    ip: varchar('ip', { length: 45 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('sessions_user_idx').on(t.userId),
    index('sessions_previous_refresh_idx').on(t.previousRefreshTokenHash),
  ],
);
