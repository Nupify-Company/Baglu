import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ObjectStorage } from '../../storage/object-storage.js';
import { TenantDatabase } from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { lockProduct } from '../product-lookup.js';
import { ProductsRepository } from '../products/repositories/products.repository.js';
import type { UpdateImageDto } from './dto/image.dto.js';
import {
  detectImage,
  MAX_IMAGES_PER_PRODUCT,
} from '../../storage/image-file.js';
import {
  ImagesRepository,
  type ProductImage,
} from './repositories/images.repository.js';

export type { ProductImage };

export const TOO_MANY_IMAGES = `A product can have at most ${MAX_IMAGES_PER_PRODUCT} images`;

@Injectable()
export class ImagesService {
  private readonly logger = new Logger(ImagesService.name);

  constructor(
    private readonly tenants: TenantDatabase,
    private readonly images: ImagesRepository,
    private readonly products: ProductsRepository,
    private readonly storage: ObjectStorage,
  ) {}

  list(tenant: TenantContext, productId: string): Promise<ProductImage[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(this.products, tx, tenant.storeId, productId);
      return this.images.list(tx, tenant.storeId, productId);
    });
  }

  async upload(
    tenant: TenantContext,
    productId: string,
    data: Buffer,
    altText: string | undefined,
  ): Promise<ProductImage> {
    const image = detectImage(data);
    if (altText && altText.length > 255) {
      throw new BadRequestException('altText is too long');
    }
    // The key is built from ids the server controls, never from the file name.
    const key = `stores/${tenant.storeId}/products/${productId}/${randomUUID()}.${image.extension}`;
    await this.storage.put(key, data, image.contentType);
    try {
      return await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(this.products, tx, tenant.storeId, productId);
        const existing = await this.images.list(tx, tenant.storeId, productId);
        if (existing.length >= MAX_IMAGES_PER_PRODUCT) {
          throw new ConflictException(TOO_MANY_IMAGES);
        }
        return this.images.add(tx, tenant.storeId, {
          productId,
          storageKey: key,
          url: this.storage.urlFor(key),
          altText: altText?.trim() || null,
          position: existing.length,
          isPrimary: existing.length === 0,
          sizeBytes: data.length,
        });
      });
    } catch (error) {
      // The row was not saved, so do not leave the file behind.
      await this.storage.delete(key).catch((cause: unknown) => {
        this.logger.warn(
          `Could not remove orphan upload ${key}: ${String(cause)}`,
        );
      });
      throw error;
    }
  }

  async update(
    tenant: TenantContext,
    productId: string,
    imageId: string,
    dto: UpdateImageDto,
  ): Promise<ProductImage[]> {
    if (dto.isPrimary === false) {
      throw new BadRequestException(
        'Pick another image as primary instead of unsetting this one',
      );
    }
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(this.products, tx, tenant.storeId, productId);
      const image = await this.images.find(
        tx,
        tenant.storeId,
        productId,
        imageId,
      );
      if (!image) throw new NotFoundException('Image not found');

      if (dto.isPrimary) {
        await this.images.makePrimary(tx, tenant.storeId, productId, imageId);
      }
      const changes = {
        ...(dto.altText !== undefined && {
          altText: dto.altText?.trim() || null,
        }),
        ...(dto.position !== undefined && { position: dto.position }),
      };
      if (Object.keys(changes).length > 0) {
        await this.images.update(
          tx,
          tenant.storeId,
          productId,
          imageId,
          changes,
        );
      }
      return this.images.list(tx, tenant.storeId, productId);
    });
  }

  async reorder(
    tenant: TenantContext,
    productId: string,
    imageIds: string[],
  ): Promise<ProductImage[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(this.products, tx, tenant.storeId, productId);
      const current = await this.images.list(tx, tenant.storeId, productId);
      const wanted = new Set(imageIds);
      if (
        wanted.size !== imageIds.length ||
        wanted.size !== current.length ||
        current.some((image) => !wanted.has(image.id))
      ) {
        throw new BadRequestException(
          'imageIds must list every image of the product exactly once',
        );
      }
      for (const [position, id] of imageIds.entries()) {
        await this.images.update(tx, tenant.storeId, productId, id, {
          position,
        });
      }
      return this.images.list(tx, tenant.storeId, productId);
    });
  }

  async remove(
    tenant: TenantContext,
    productId: string,
    imageId: string,
  ): Promise<void> {
    const key = await this.tenants.run(
      { storeId: tenant.storeId },
      async (tx) => {
        await lockProduct(this.products, tx, tenant.storeId, productId);
        const image = await this.images.find(
          tx,
          tenant.storeId,
          productId,
          imageId,
        );
        if (!image) throw new NotFoundException('Image not found');
        await this.images.delete(tx, tenant.storeId, productId, imageId);
        // The first remaining image takes over as the primary one.
        if (image.isPrimary) {
          await this.images.promoteFirst(tx, tenant.storeId, productId);
        }
        return image.storageKey;
      },
    );
    await this.storage.delete(key).catch((cause: unknown) => {
      this.logger.warn(`Could not remove file ${key}: ${String(cause)}`);
    });
  }
}
