import { Injectable } from '@nestjs/common';
import { hashToken } from '../auth/session.service.js';
import { PlatformAdminsRepository } from './repositories/platform-admins.repository.js';

export const IDLE_MS = 30 * 60_000;

export interface PlatformPrincipal {
  adminId: string;
  sessionId: string;
  email: string;
  name: string;
}

/**
 * Reads platform sessions and impersonations. It depends on nothing but its
 * repository, so the tenant guard can use it without a circular import.
 */
@Injectable()
export class PlatformSessionService {
  constructor(private readonly admins: PlatformAdminsRepository) {}

  async validate(token: string): Promise<PlatformPrincipal | null> {
    const row = await this.admins.findSession(hashToken(token));
    const now = new Date();
    if (
      !row ||
      row.revokedAt ||
      !row.adminIsActive ||
      !row.mfaConfirmedAt ||
      row.idleExpiresAt <= now ||
      row.absoluteExpiresAt <= now
    ) {
      return null;
    }
    // Each use pushes the idle limit forward, never past the absolute one.
    const next = new Date(
      Math.min(now.getTime() + IDLE_MS, row.absoluteExpiresAt.getTime()),
    );
    await this.admins.extendSession(row.sessionId, next);
    return {
      adminId: row.adminId,
      sessionId: row.sessionId,
      email: row.email,
      name: row.name,
    };
  }

  /** The running read-only look this admin has into this store, if any. */
  activeImpersonation(
    adminId: string,
    storeId: string,
  ): Promise<{ id: string } | null> {
    return this.admins.findActiveImpersonation(adminId, storeId);
  }
}
