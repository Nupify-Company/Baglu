import { Injectable } from '@nestjs/common';
import { and, eq, gte, isNull } from 'drizzle-orm';
import { DatabaseService } from '../../database/database.service.js';
import {
  platformAdmins,
  platformImpersonations,
  platformSessions,
} from '../../database/schema/index.js';
import { hashToken } from '../auth/session.service.js';

export const IDLE_MS = 30 * 60_000;

export interface PlatformPrincipal {
  adminId: string;
  sessionId: string;
  email: string;
  name: string;
}

/**
 * Reads platform sessions and impersonations. It depends on nothing but the
 * database, so the tenant guard can use it without a circular import.
 */
@Injectable()
export class PlatformSessionService {
  constructor(private readonly database: DatabaseService) {}

  async validate(token: string): Promise<PlatformPrincipal | null> {
    const [row] = await this.database.db
      .select({
        sessionId: platformSessions.id,
        idle: platformSessions.idleExpiresAt,
        absolute: platformSessions.absoluteExpiresAt,
        revoked: platformSessions.revokedAt,
        adminId: platformAdmins.id,
        email: platformAdmins.email,
        name: platformAdmins.name,
        active: platformAdmins.isActive,
        confirmed: platformAdmins.mfaConfirmedAt,
      })
      .from(platformSessions)
      .innerJoin(
        platformAdmins,
        eq(platformAdmins.id, platformSessions.adminId),
      )
      .where(eq(platformSessions.tokenHash, hashToken(token)))
      .limit(1);
    const now = new Date();
    if (
      !row ||
      row.revoked ||
      !row.active ||
      !row.confirmed ||
      row.idle <= now ||
      row.absolute <= now
    ) {
      return null;
    }
    // Each use pushes the idle limit forward, never past the absolute one.
    const next = new Date(
      Math.min(now.getTime() + IDLE_MS, row.absolute.getTime()),
    );
    await this.database.db
      .update(platformSessions)
      .set({ idleExpiresAt: next })
      .where(eq(platformSessions.id, row.sessionId));
    return {
      adminId: row.adminId,
      sessionId: row.sessionId,
      email: row.email,
      name: row.name,
    };
  }

  /** The running read-only look this admin has into this store, if any. */
  async activeImpersonation(
    adminId: string,
    storeId: string,
  ): Promise<{ id: string } | null> {
    const [row] = await this.database.db
      .select({ id: platformImpersonations.id })
      .from(platformImpersonations)
      .where(
        and(
          eq(platformImpersonations.adminId, adminId),
          eq(platformImpersonations.storeId, storeId),
          isNull(platformImpersonations.endedAt),
          gte(platformImpersonations.expiresAt, new Date()),
        ),
      )
      .limit(1);
    return row ?? null;
  }
}
