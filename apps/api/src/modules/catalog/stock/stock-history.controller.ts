import { Controller, Get, Query } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../../common/decorators/tenant-scoped.decorator.js';
import type { Page } from '../../../common/http/pagination.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { ListStockMovementsQueryDto } from './dto/stock-history.dto.js';
import {
  type StockHistoryEntry,
  StockHistoryService,
} from './stock-history.service.js';

@ApiTags('Catalog - stock')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('catalog/stock-movements')
export class StockHistoryController {
  constructor(private readonly history: StockHistoryService) {}

  @Get()
  @RequirePermission('catalog:read')
  @ApiOperation({
    summary: 'Stock movement history of the store, newest first',
  })
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListStockMovementsQueryDto,
  ): Promise<Page<StockHistoryEntry>> {
    return this.history.list(tenant, query);
  }
}
