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
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../../common/decorators/tenant-scoped.decorator.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { CreateVariantDto, UpdateVariantDto } from './dto/variant.dto.js';
import { type Variant, VariantsService } from './variants.service.js';

@ApiTags('Catalog - variants')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('catalog/products/:productId/variants')
export class VariantsController {
  constructor(private readonly variants: VariantsService) {}

  @Get()
  @RequirePermission('catalog:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
  ): Promise<Variant[]> {
    return this.variants.list(tenant, productId);
  }

  @Post()
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Create a variant: one value per option group' })
  create(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateVariantDto,
  ): Promise<Variant> {
    return this.variants.create(tenant, productId, dto);
  }

  @Patch(':variantId')
  @RequirePermission('catalog:write')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
    @Body() dto: UpdateVariantDto,
  ): Promise<Variant> {
    return this.variants.update(tenant, productId, variantId, dto);
  }

  @Delete(':variantId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('catalog:write')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('variantId', ParseUUIDPipe) variantId: string,
  ): Promise<void> {
    return this.variants.remove(tenant, productId, variantId);
  }
}
