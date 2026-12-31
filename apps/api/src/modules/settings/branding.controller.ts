import {
  Controller,
  Delete,
  Param,
  ParseEnumPipe,
  Put,
  Req,
} from '@nestjs/common';
import { ApiConsumes, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../common/decorators/tenant-scoped.decorator.js';
import { readImageUpload } from '../storage/image-upload.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import { type BrandingAsset, BrandingService } from './branding.service.js';
import type { StoreSettings } from './settings.service.js';

const ASSETS = { logo: 'logo', favicon: 'favicon' } as const;

@ApiTags('Store settings')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('settings')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @Put(':asset')
  @RequirePermission('settings:manage')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload the logo or the favicon (JPEG, PNG or WebP, up to 5 MB)',
  })
  async upload(
    @CurrentTenant() tenant: TenantContext,
    @Param('asset', new ParseEnumPipe(ASSETS)) asset: BrandingAsset,
    @Req() request: FastifyRequest,
  ): Promise<StoreSettings> {
    const { data } = await readImageUpload(request);
    return this.branding.upload(tenant, asset, data);
  }

  @Delete(':asset')
  @RequirePermission('settings:manage')
  @ApiOperation({ summary: 'Remove the logo or the favicon' })
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('asset', new ParseEnumPipe(ASSETS)) asset: BrandingAsset,
  ): Promise<StoreSettings> {
    return this.branding.remove(tenant, asset);
  }
}
