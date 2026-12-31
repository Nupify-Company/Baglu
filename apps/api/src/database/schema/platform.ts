import {
  bigint,
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { stores } from './stores.js';

/** People who operate Baglu itself. Separate from store users. */
export const platformAdmins = pgTable('platform_admins', {
  id: uuid('id').defaultRandom().primaryKey(),
  // Stored lower case.
  email: varchar('email', { length: 255 }).notNull().unique(),
  name: varchar('name', { length: 150 }).notNull(),
  passwordHash: text('password_hash'),
  // The TOTP secret, encrypted with PLATFORM_MFA_KEY (AES-256-GCM).
  mfaSecretEncrypted: text('mfa_secret_encrypted'),
  // Set once the person proves they hold the authenticator.
  mfaConfirmedAt: timestamp('mfa_confirmed_at', { withTimezone: true }),
  // Last accepted 30 s time step, so a code can be used only once.
  mfaLastStep: bigint('mfa_last_step', { mode: 'number' }),
  enrollmentTokenHash: text('enrollment_token_hash'),
  enrollmentExpiresAt: timestamp('enrollment_expires_at', {
    withTimezone: true,
  }),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const platformSessions = pgTable(
  'platform_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => platformAdmins.id),
    tokenHash: text('token_hash').notNull().unique(),
    // Moves forward while the session is used; the absolute limit does not.
    idleExpiresAt: timestamp('idle_expires_at', {
      withTimezone: true,
    }).notNull(),
    absoluteExpiresAt: timestamp('absolute_expires_at', {
      withTimezone: true,
    }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('platform_sessions_admin_idx').on(t.adminId)],
);

/** A time-boxed, read-only look into one store, with the reason on record. */
export const platformImpersonations = pgTable(
  'platform_impersonations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    adminId: uuid('admin_id')
      .notNull()
      .references(() => platformAdmins.id),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    reason: varchar('reason', { length: 500 }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('platform_impersonations_lookup_idx').on(t.adminId, t.storeId)],
);
