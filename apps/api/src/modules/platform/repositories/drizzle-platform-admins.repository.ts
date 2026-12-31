import { Injectable } from '@nestjs/common';
import { and, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { isUniqueViolation } from '../../../common/http/db-errors.js';
import { DatabaseService } from '../../../database/database.service.js';
import {
  platformAdmins,
  platformImpersonations,
  platformSessions,
} from '../../../database/schema/index.js';
import {
  DuplicatePlatformAdminError,
  type PlatformAdminRecord,
  PlatformAdminsRepository,
  type PlatformSessionRecord,
} from './platform-admins.repository.js';

@Injectable()
export class DrizzlePlatformAdminsRepository extends PlatformAdminsRepository {
  constructor(private readonly database: DatabaseService) {
    super();
  }

  async create(data: {
    email: string;
    name: string;
    enrollmentTokenHash: string;
    enrollmentExpiresAt: Date;
  }): Promise<void> {
    try {
      await this.database.db.insert(platformAdmins).values(data);
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicatePlatformAdminError();
      throw error;
    }
  }

  async reissueEnrollment(
    email: string,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<boolean> {
    const rows = await this.database.db
      .update(platformAdmins)
      .set({ enrollmentTokenHash: tokenHash, enrollmentExpiresAt: expiresAt })
      .where(
        and(
          eq(platformAdmins.email, email),
          isNull(platformAdmins.mfaConfirmedAt),
        ),
      )
      .returning({ id: platformAdmins.id });
    return rows.length > 0;
  }

  async findByEmail(email: string): Promise<PlatformAdminRecord | undefined> {
    const [admin] = await this.database.db
      .select()
      .from(platformAdmins)
      .where(eq(platformAdmins.email, email))
      .limit(1);
    return admin;
  }

  async completeEnrollment(
    adminId: string,
    expectedTokenHash: string,
    passwordHash: string,
    mfaSecretEncrypted: string,
  ): Promise<boolean> {
    const rows = await this.database.db
      .update(platformAdmins)
      .set({
        passwordHash,
        mfaSecretEncrypted,
        // One use only.
        enrollmentTokenHash: null,
        enrollmentExpiresAt: null,
      })
      .where(
        and(
          eq(platformAdmins.id, adminId),
          eq(platformAdmins.enrollmentTokenHash, expectedTokenHash),
        ),
      )
      .returning({ id: platformAdmins.id });
    return rows.length > 0;
  }

  async confirmMfa(adminId: string): Promise<void> {
    await this.database.db
      .update(platformAdmins)
      .set({ mfaConfirmedAt: sql`now()` })
      .where(eq(platformAdmins.id, adminId));
  }

  async acceptMfaStep(adminId: string, step: number): Promise<boolean> {
    const accepted = await this.database.db
      .update(platformAdmins)
      .set({ mfaLastStep: step })
      .where(
        and(
          eq(platformAdmins.id, adminId),
          sql`(${platformAdmins.mfaLastStep} IS NULL OR ${platformAdmins.mfaLastStep} < ${step})`,
        ),
      )
      .returning({ id: platformAdmins.id });
    return accepted.length > 0;
  }

  async createSession(data: {
    adminId: string;
    tokenHash: string;
    idleExpiresAt: Date;
    absoluteExpiresAt: Date;
  }): Promise<void> {
    await this.database.db.insert(platformSessions).values(data);
  }

  async findSession(
    tokenHash: string,
  ): Promise<PlatformSessionRecord | undefined> {
    const [row] = await this.database.db
      .select({
        sessionId: platformSessions.id,
        idleExpiresAt: platformSessions.idleExpiresAt,
        absoluteExpiresAt: platformSessions.absoluteExpiresAt,
        revokedAt: platformSessions.revokedAt,
        adminId: platformAdmins.id,
        email: platformAdmins.email,
        name: platformAdmins.name,
        adminIsActive: platformAdmins.isActive,
        mfaConfirmedAt: platformAdmins.mfaConfirmedAt,
      })
      .from(platformSessions)
      .innerJoin(
        platformAdmins,
        eq(platformAdmins.id, platformSessions.adminId),
      )
      .where(eq(platformSessions.tokenHash, tokenHash))
      .limit(1);
    return row;
  }

  async extendSession(sessionId: string, idleExpiresAt: Date): Promise<void> {
    await this.database.db
      .update(platformSessions)
      .set({ idleExpiresAt })
      .where(eq(platformSessions.id, sessionId));
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.database.db
      .update(platformSessions)
      .set({ revokedAt: sql`now()` })
      .where(
        and(
          eq(platformSessions.id, sessionId),
          isNull(platformSessions.revokedAt),
        ),
      );
  }

  async purgeExpiredSessions(): Promise<void> {
    await this.database.db
      .delete(platformSessions)
      .where(lt(platformSessions.absoluteExpiresAt, new Date()));
  }

  /** Impersonations are row-secured: they can only be read as their own admin. */
  findActiveImpersonation(
    adminId: string,
    storeId: string,
  ): Promise<{ id: string } | null> {
    return this.database.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.platform_admin_id', ${adminId}, true)`,
      );
      const [row] = await tx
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
    });
  }
}
