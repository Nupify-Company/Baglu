import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../../common/decorators/tenant-scoped.decorator.js';
import type { Page } from '../../../common/http/pagination.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import {
  CreateProductDto,
  ListProductsQueryDto,
  UpdateProductDto,
} from './dto/product.dto.js';
import { type Product, ProductsService } from './products.service.js';

@ApiTags('Catalog - products')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('catalog/products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get()
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'List products of the active store' })
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListProductsQueryDto,
  ): Promise<Page<Product>> {
    return this.products.list(tenant, query);
  }

  @Get(':id')
  @RequirePermission('catalog:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Product> {
    return this.products.get(tenant, id);
  }

  @Post()
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Create a product (starts as a draft)' })
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateProductDto,
  ): Promise<Product> {
    return this.products.create(tenant, dto);
  }

  @Patch(':id')
  @RequirePermission('catalog:write')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<Product> {
    return this.products.update(tenant, id, dto);
  }
}
