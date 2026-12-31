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
  Put,
  Req,
} from '@nestjs/common';
import { ApiConsumes, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator.js';
import { RequirePermission } from '../../../common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../../../common/decorators/tenant-scoped.decorator.js';
import { readImageUpload } from '../../storage/image-upload.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { ReorderImagesDto, UpdateImageDto } from './dto/image.dto.js';
import { type ProductImage, ImagesService } from './images.service.js';

@ApiTags('Catalog - images')
@ApiHeader({ name: 'X-Store-Id', required: true })
@TenantScoped()
@Controller('catalog/products/:productId/images')
export class ImagesController {
  constructor(private readonly images: ImagesService) {}

  @Get()
  @RequirePermission('catalog:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
  ): Promise<ProductImage[]> {
    return this.images.list(tenant, productId);
  }

  @Post()
  @RequirePermission('catalog:write')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({
    summary: 'Upload an image (JPEG, PNG or WebP, up to 5 MB)',
  })
  async upload(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Req() request: FastifyRequest,
  ): Promise<ProductImage> {
    const { data, fields } = await readImageUpload(request);
    const altText = fields['altText'];
    return this.images.upload(tenant, productId, data, altText);
  }

  @Put('order')
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Set the display order of the images' })
  reorder(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: ReorderImagesDto,
  ): Promise<ProductImage[]> {
    return this.images.reorder(tenant, productId, dto.imageIds);
  }

  @Patch(':imageId')
  @RequirePermission('catalog:write')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Body() dto: UpdateImageDto,
  ): Promise<ProductImage[]> {
    return this.images.update(tenant, productId, imageId, dto);
  }

  @Delete(':imageId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermission('catalog:write')
  remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ): Promise<void> {
    return this.images.remove(tenant, productId, imageId);
  }
}
