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
import {
  CreateOptionGroupDto,
  CreateOptionValueDto,
  UpdateOptionGroupDto,
} from './dto/option.dto.js';
import { type OptionGroup, OptionsService } from './options.service.js';

@ApiTags('Catalog - options')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('catalog/products/:productId/options')
export class OptionsController {
  constructor(private readonly options: OptionsService) {}

  @Get()
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'List the option groups of a product' })
  list(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
  ): Promise<OptionGroup[]> {
    return this.options.list(tenant, productId);
  }

  @Post()
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Add an option group (size, color, voltage...)' })
  create(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: CreateOptionGroupDto,
  ): Promise<OptionGroup> {
    return this.options.createGroup(tenant, productId, dto);
  }

  @Patch(':groupId')
  @RequirePermission('catalog:write')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: UpdateOptionGroupDto,
  ): Promise<OptionGroup> {
    return this.options.updateGroup(tenant, productId, groupId, dto);
  }

  @Delete(':groupId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('catalog:write')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
  ): Promise<void> {
    return this.options.deleteGroup(tenant, productId, groupId);
  }

  @Post(':groupId/values')
  @RequirePermission('catalog:write')
  addValue(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Body() dto: CreateOptionValueDto,
  ): Promise<OptionGroup> {
    return this.options.addValue(tenant, productId, groupId, dto);
  }

  @Delete(':groupId/values/:valueId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('catalog:write')
  removeValue(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('groupId', ParseUUIDPipe) groupId: string,
    @Param('valueId', ParseUUIDPipe) valueId: string,
  ): Promise<void> {
    return this.options.deleteValue(tenant, productId, groupId, valueId);
  }
}
