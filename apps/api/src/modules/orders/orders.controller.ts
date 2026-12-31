import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../common/decorators/tenant-scoped.decorator.js';
import type { Page } from '../../common/http/pagination.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import { ChangeOrderStatusDto, ListOrdersQueryDto } from './dto/order.dto.js';
import {
  type Order,
  type OrderSummary,
  OrdersService,
} from './orders.service.js';

@ApiTags('Orders')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Orders of the store, newest first' })
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListOrdersQueryDto,
  ): Promise<Page<OrderSummary>> {
    return this.orders.list(tenant, query);
  }

  @Get('summary')
  @RequirePermission('orders:read')
  @ApiOperation({
    summary:
      'Orders per status and when the newest new one arrived (for the badge)',
  })
  summary(@CurrentTenant() tenant: TenantContext) {
    return this.orders.summary(tenant);
  }

  @Get(':id')
  @RequirePermission('orders:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Order> {
    return this.orders.get(tenant, id);
  }

  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('orders:manage')
  @ApiOperation({
    summary:
      'Move the order along. Confirming takes stock; cancelling gives it back.',
  })
  changeStatus(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeOrderStatusDto,
  ): Promise<Order> {
    return this.orders.changeStatus(tenant, id, dto);
  }
}
