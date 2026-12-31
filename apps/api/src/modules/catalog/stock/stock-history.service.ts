import { Injectable } from '@nestjs/common';
import type { Page } from '../../../common/http/pagination.js';
import { TenantDatabase } from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import type { ListStockMovementsQueryDto } from './dto/stock-history.dto.js';
import {
  type StockHistoryEntry,
  StockRepository,
} from './repositories/stock.repository.js';

export type { StockHistoryEntry };

@Injectable()
export class StockHistoryService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly stock: StockRepository,
  ) {}

  /** Newest first. Movements are never edited or removed, so this is the audit trail. */
  list(
    tenant: TenantContext,
    query: ListStockMovementsQueryDto,
  ): Promise<Page<StockHistoryEntry>> {
    return this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.stock.history(tx, tenant.storeId, query),
    );
  }
}
