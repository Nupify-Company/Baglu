import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../../common/decorators/tenant-scoped.decorator.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { CreateStockMovementDto } from './dto/stock-movement.dto.js';
import { type MovementResult, StockService } from './stock.service.js';

@ApiTags('Catalog - stock')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('catalog/products/:productId/variants/:variantId/stock-movements')
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Post()
  @RequirePermission('catalog:write')
  @ApiOperation({
    summary: 'Record a manual stock entry, removal or count adjustment',
  })
  create(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: CreateStockMovementDto,
  ): Promise<MovementResult> {
    return this.stock.move(tenant, productId, {
      variantId,
      type: dto.type,
      quantity: dto.quantity,
      targetQuantity: dto.targetQuantity,
      reason: dto.reason,
    });
  }
}
