import { Injectable } from '@nestjs/common';
import { and, count, desc, eq, gte, like, lt, type SQL } from 'drizzle-orm';
import { type Page, pageOffset } from '../../common/http/pagination.js';
import { auditLogs } from '../../database/schema/index.js';
import { TenantDatabase } from '../tenancy/tenant-database.service.js';
import type { ListAuditQueryDto } from '../platform/dto/platform.dto.js';

export type AuditRecord = Omit<typeof auditLogs.$inferSelect, never>;

@Injectable()
export class AuditQueryService {
  constructor(private readonly tenants: TenantDatabase) {}

  list(adminId: string, query: ListAuditQueryDto): Promise<Page<AuditRecord>> {
    return this.tenants.run({ platformAdminId: adminId }, async (tx) => {
      const filters: SQL[] = [];
      if (query.storeId) filters.push(eq(auditLogs.storeId, query.storeId));
      if (query.actorId) filters.push(eq(auditLogs.actorId, query.actorId));
      if (query.action) {
        filters.push(
          query.action.endsWith('.*')
            ? like(auditLogs.action, `${query.action.slice(0, -1)}%`)
            : eq(auditLogs.action, query.action),
        );
      }
      if (query.from) filters.push(gte(auditLogs.occurredAt, query.from));
      if (query.to) filters.push(lt(auditLogs.occurredAt, query.to));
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
        .limit(query.pageSize)
        .offset(pageOffset(query));
      return { items, page: query.page, pageSize: query.pageSize, total };
    });
  }
}
