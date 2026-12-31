import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../common/decorators/tenant-scoped.decorator.js';
import type { Page } from '../../common/http/pagination.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import {
  CreateCouponDto,
  ListCouponsQueryDto,
  UpdateCouponDto,
} from './dto/coupon.dto.js';
import { type Coupon, CouponsService } from './coupons.service.js';

@ApiTags('Coupons')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get()
  @RequirePermission('orders:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListCouponsQueryDto,
  ): Promise<Page<Coupon>> {
    return this.coupons.list(tenant, query);
  }

  @Get(':id')
  @RequirePermission('orders:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Coupon> {
    return this.coupons.get(tenant, id);
  }

  @Post()
  @RequirePermission('settings:manage')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateCouponDto,
  ): Promise<Coupon> {
    return this.coupons.create(tenant, dto);
  }

  @Patch(':id')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Change value, expiry, limit or active flag' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCouponDto,
  ): Promise<Coupon> {
    return this.coupons.update(tenant, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('settings:manage')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.coupons.remove(tenant, id);
  }
}
