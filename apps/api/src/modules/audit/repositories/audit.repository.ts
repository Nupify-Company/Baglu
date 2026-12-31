import type { Page } from '../../../common/http/pagination.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';

export interface AuditRecord {
  id: string;
  occurredAt: Date;
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  storeId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: Record<string, unknown>;
}

export type NewAuditRecord = Omit<AuditRecord, 'id' | 'occurredAt'>;

export interface AuditFilter {
  storeId?: string;
  actorId?: string;
  /** An exact action, or a prefix ending in ".*". */
  action?: string;
  from?: Date;
  to?: Date;
  page: number;
  pageSize: number;
}

/** The append-only trail of administrative actions. */
export abstract class AuditRepository {
  abstract append(tx: TenantTransaction, record: NewAuditRecord): Promise<void>;

  /** Newest first. */
  abstract search(
    tx: TenantTransaction,
    filter: AuditFilter,
  ): Promise<Page<AuditRecord>>;
}
