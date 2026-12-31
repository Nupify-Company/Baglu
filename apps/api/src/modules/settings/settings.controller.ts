import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../common/decorators/tenant-scoped.decorator.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import { UpdateHoursDto, UpdateSettingsDto } from './dto/settings.dto.js';
import {
  type OpeningHours,
  type StoreSettings,
  SettingsService,
} from './settings.service.js';

@ApiTags('Store settings')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  @RequirePermission('store:read')
  @ApiOperation({ summary: 'Contact, appearance, payment and delivery info' })
  get(@CurrentTenant() tenant: TenantContext): Promise<StoreSettings> {
    return this.settings.get(tenant);
  }

  @Patch()
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Change settings; null clears an optional field' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: UpdateSettingsDto,
  ): Promise<StoreSettings> {
    return this.settings.update(tenant, dto);
  }

  @Get('hours')
  @RequirePermission('store:read')
  hours(@CurrentTenant() tenant: TenantContext): Promise<OpeningHours> {
    return this.settings.getHours(tenant);
  }

  @Put('hours')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Replace the weekly opening hours (Brasilia time)' })
  setHours(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: UpdateHoursDto,
  ): Promise<OpeningHours> {
    return this.settings.setHours(tenant, dto);
  }
}
