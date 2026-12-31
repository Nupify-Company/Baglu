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
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../../common/decorators/tenant-scoped.decorator.js';
import type { Page } from '../../../common/http/pagination.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { type Category, CategoriesService } from './categories.service.js';
import {
  CreateCategoryDto,
  ListCategoriesQueryDto,
  UpdateCategoryDto,
} from './dto/category.dto.js';

@ApiTags('Catalog - categories')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('catalog/categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'List categories of the active store' })
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query() query: ListCategoriesQueryDto,
  ): Promise<Page<Category>> {
    return this.categories.list(tenant, query);
  }

  @Get(':id')
  @RequirePermission('catalog:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Category> {
    return this.categories.get(tenant, id);
  }

  @Post()
  @RequirePermission('catalog:write')
  create(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: CreateCategoryDto,
  ): Promise<Category> {
    return this.categories.create(tenant, dto);
  }

  @Patch(':id')
  @RequirePermission('catalog:write')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ): Promise<Category> {
    return this.categories.update(tenant, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('catalog:write')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.categories.remove(tenant, id);
  }
}
