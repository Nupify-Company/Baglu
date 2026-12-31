import { Injectable } from '@nestjs/common';
import type { TenantTransaction } from '../tenancy/tenant-database.service.js';
import { AuditRepository } from './repositories/audit.repository.js';

export interface AuditEntry {
  actor: {
    type: 'STORE_USER' | 'PLATFORM_ADMIN' | 'SYSTEM';
    id?: string | null;
    label?: string | null;
  };
  storeId?: string | null;
  /** Dotted verb, e.g. "coupon.create" or "platform.store.suspend". */
  action: string;
  target?: { type: string; id: string };
  /** Facts about the change. Never passwords, tokens or customer data. */
  metadata?: Record<string, unknown>;
}

/**
 * Writes inside the caller's transaction, so the record exists exactly when the
 * change does. The table only accepts inserts.
 */
@Injectable()
export class AuditService {
  constructor(private readonly records: AuditRepository) {}

  async record(tx: TenantTransaction, entry: AuditEntry): Promise<void> {
    await this.records.append(tx, {
      actorType: entry.actor.type,
      actorId: entry.actor.id ?? null,
      actorLabel: entry.actor.label ?? null,
      storeId: entry.storeId ?? null,
      action: entry.action,
      targetType: entry.target?.type ?? null,
      targetId: entry.target?.id ?? null,
      metadata: entry.metadata ?? {},
    });
  }

  /** Shortcut for a signed-in store member. */
  recordStoreUser(
    tx: TenantTransaction,
    tenant: { storeId: string; userId: string },
    action: string,
    target?: { type: string; id: string },
    metadata?: Record<string, unknown>,
  ): Promise<void> {
    return this.record(tx, {
      actor: { type: 'STORE_USER', id: tenant.userId },
      storeId: tenant.storeId,
      action,
      target,
      metadata,
    });
  }
}
