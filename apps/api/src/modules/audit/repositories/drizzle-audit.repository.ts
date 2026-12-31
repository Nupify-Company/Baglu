import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, like, lt, type SQL } from 'drizzle-orm';
import { pageOffset, type Page } from '../../../common/http/pagination.js';
import { auditLogs } from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import {
  type AuditFilter,
  type AuditRecord,
  AuditRepository,
  type NewAuditRecord,
} from './audit.repository.js';

@Injectable()
export class DrizzleAuditRepository extends AuditRepository {
  async append(tx: TenantTransaction, record: NewAuditRecord): Promise<void> {
    await tx.insert(auditLogs).values(record);
  }

  async search(
    tx: TenantTransaction,
    filter: AuditFilter,
  ): Promise<Page<AuditRecord>> {
    const filters: SQL[] = [];
    if (filter.storeId) filters.push(eq(auditLogs.storeId, filter.storeId));
    if (filter.actorId) filters.push(eq(auditLogs.actorId, filter.actorId));
    if (filter.action) {
      filters.push(
        filter.action.endsWith('.*')
          ? like(auditLogs.action, `${filter.action.slice(0, -1)}%`)
          : eq(auditLogs.action, filter.action),
      );
    }
    if (filter.from) filters.push(gte(auditLogs.occurredAt, filter.from));
    if (filter.to) filters.push(lt(auditLogs.occurredAt, filter.to));
    const where = filters.length ? and(...filters) : undefined;
    const [{ total }] = await tx
      .select({ total: count() })
      .from(auditLogs)
      .where(where);
    const items = await tx
      .select()
      .from(auditLogs)
      .where(where)
      .orderBy(desc(auditLogs.occurredAt), desc(auditLogs.id))
      .limit(filter.pageSize)
      .offset(pageOffset(filter));
    return { items, page: filter.page, pageSize: filter.pageSize, total };
  }
}
