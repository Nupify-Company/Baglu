import { Injectable } from '@nestjs/common';
import type { Page } from '../../common/http/pagination.js';
import type { ListAuditQueryDto } from '../platform/dto/platform.dto.js';
import { TenantDatabase } from '../tenancy/tenant-database.service.js';
import {
  type AuditRecord,
  AuditRepository,
} from './repositories/audit.repository.js';

export type { AuditRecord };

@Injectable()
export class AuditQueryService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly audit: AuditRepository,
  ) {}

  list(adminId: string, query: ListAuditQueryDto): Promise<Page<AuditRecord>> {
    return this.tenants.run({ platformAdminId: adminId }, (tx) =>
      this.audit.search(tx, query),
    );
  }
}
