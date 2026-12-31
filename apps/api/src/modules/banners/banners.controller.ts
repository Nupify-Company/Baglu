import {
  BadRequestException,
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
  Put,
  Req,
} from '@nestjs/common';
import { ApiConsumes, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { FastifyRequest } from 'fastify';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../common/decorators/tenant-scoped.decorator.js';
import { readImageUpload } from '../storage/image-upload.js';
import type { TenantContext } from '../tenancy/tenant.guard.js';
import {
  CreateBannerDto,
  ReorderBannersDto,
  UpdateBannerDto,
} from './dto/banner.dto.js';
import { type Banner, BannersService } from './banners.service.js';

@ApiTags('Banners')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('banners')
export class BannersController {
  constructor(private readonly banners: BannersService) {}

  @Get()
  @RequirePermission('store:read')
  @ApiOperation({ summary: 'Every banner, hidden ones included, in order' })
  list(@CurrentTenant() tenant: TenantContext): Promise<Banner[]> {
    return this.banners.list(tenant);
  }

  @Post()
  @RequirePermission('store:update')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary:
      'Add a banner: the image (JPEG, PNG or WebP, up to 5 MB) plus title and targetUrl',
  })
  async create(
    @CurrentTenant() tenant: TenantContext,
    @Req() request: FastifyRequest,
  ): Promise<Banner> {
    const { data, fields } = await readImageUpload(request);
    const dto = plainToInstance(CreateBannerDto, {
      title: fields['title'],
      targetUrl: fields['targetUrl'],
    });
    const errors = await validate(dto, { whitelist: true });
    if (errors.length > 0) {
      throw new BadRequestException(
        errors.flatMap((e) => Object.values(e.constraints ?? {})),
      );
    }
    return this.banners.create(tenant, dto, data);
  }

  @Put('order')
  @RequirePermission('store:update')
  @ApiOperation({ summary: 'Set the display order of the banners' })
  reorder(
    @CurrentTenant() tenant: TenantContext,
    @Body() dto: ReorderBannersDto,
  ): Promise<Banner[]> {
    return this.banners.reorder(tenant, dto.bannerIds);
  }

  @Patch(':id')
  @RequirePermission('store:update')
  @ApiOperation({ summary: 'Edit title and link, or hide and show a banner' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateBannerDto,
  ): Promise<Banner> {
    return this.banners.update(tenant, id, dto);
  }

  @Put(':id/image')
  @RequirePermission('store:update')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Replace the image of a banner' })
  async replaceImage(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: FastifyRequest,
  ): Promise<Banner> {
    const { data } = await readImageUpload(request);
    return this.banners.replaceImage(tenant, id, data);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('store:update')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.banners.remove(tenant, id);
  }
}
