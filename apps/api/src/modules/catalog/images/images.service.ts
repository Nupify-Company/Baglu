import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, ne } from 'drizzle-orm';
import { productImages } from '../../../database/schema/index.js';
import { ObjectStorage } from '../../storage/object-storage.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { lockProduct } from '../product-lookup.js';
import type { UpdateImageDto } from './dto/image.dto.js';
import { detectImage, MAX_IMAGES_PER_PRODUCT } from './image-file.js';

export interface ProductImage {
  id: string;
  productId: string;
  url: string;
  altText: string | null;
  position: number;
  isPrimary: boolean;
  createdAt: Date;
}

const toImage = (row: typeof productImages.$inferSelect): ProductImage => ({
  id: row.id,
  productId: row.productId,
  url: row.url,
  altText: row.altText,
  position: row.position,
  isPrimary: row.isPrimary,
  createdAt: row.createdAt,
});

export const TOO_MANY_IMAGES = `A product can have at most ${MAX_IMAGES_PER_PRODUCT} images`;

@Injectable()
export class ImagesService {
  private readonly logger = new Logger(ImagesService.name);

  constructor(
    private readonly tenants: TenantDatabase,
    private readonly storage: ObjectStorage,
  ) {}

  list(tenant: TenantContext, productId: string): Promise<ProductImage[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(tx, tenant.storeId, productId);
      return this.load(tx, tenant.storeId, productId);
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
        await lockProduct(tx, tenant.storeId, productId);
        const existing = await this.load(tx, tenant.storeId, productId);
        if (existing.length >= MAX_IMAGES_PER_PRODUCT) {
          throw new ConflictException(TOO_MANY_IMAGES);
        }
        const [created] = await tx
          .insert(productImages)
          .values({
            storeId: tenant.storeId,
            productId,
            storageKey: key,
            url: this.storage.urlFor(key),
            altText: altText?.trim() || null,
            position: existing.length,
            isPrimary: existing.length === 0,
            sizeBytes: data.length,
          })
          .returning();
        return toImage(created!);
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
      await lockProduct(tx, tenant.storeId, productId);
      const [image] = await tx
        .select()
        .from(productImages)
        .where(this.where(tenant.storeId, productId, imageId))
        .limit(1);
      if (!image) throw new NotFoundException('Image not found');

      if (dto.isPrimary) {
        // The partial unique index allows one primary: release before taking.
        await tx
          .update(productImages)
          .set({ isPrimary: false })
          .where(
            and(
              eq(productImages.storeId, tenant.storeId),
              eq(productImages.productId, productId),
              ne(productImages.id, imageId),
            ),
          );
        await tx
          .update(productImages)
          .set({ isPrimary: true })
          .where(this.where(tenant.storeId, productId, imageId));
      }
      const changes = {
        ...(dto.altText !== undefined && {
          altText: dto.altText?.trim() || null,
        }),
        ...(dto.position !== undefined && { position: dto.position }),
      };
      if (Object.keys(changes).length > 0) {
        await tx
          .update(productImages)
          .set(changes)
          .where(this.where(tenant.storeId, productId, imageId));
      }
      return this.load(tx, tenant.storeId, productId);
    });
  }

  async reorder(
    tenant: TenantContext,
    productId: string,
    imageIds: string[],
  ): Promise<ProductImage[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(tx, tenant.storeId, productId);
      const current = await this.load(tx, tenant.storeId, productId);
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
        await tx
          .update(productImages)
          .set({ position })
          .where(this.where(tenant.storeId, productId, id));
      }
      return this.load(tx, tenant.storeId, productId);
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
        await lockProduct(tx, tenant.storeId, productId);
        const [image] = await tx
          .select()
          .from(productImages)
          .where(this.where(tenant.storeId, productId, imageId))
          .limit(1);
        if (!image) throw new NotFoundException('Image not found');
        await tx
          .delete(productImages)
          .where(this.where(tenant.storeId, productId, imageId));
        if (image.isPrimary) {
          // The first remaining image takes over as the primary one.
          const [next] = await tx
            .select({ id: productImages.id })
            .from(productImages)
            .where(
              and(
                eq(productImages.storeId, tenant.storeId),
                eq(productImages.productId, productId),
              ),
            )
            .orderBy(asc(productImages.position), asc(productImages.createdAt))
            .limit(1);
          if (next) {
            await tx
              .update(productImages)
              .set({ isPrimary: true })
              .where(this.where(tenant.storeId, productId, next.id));
          }
        }
        return image.storageKey;
      },
    );
    await this.storage.delete(key).catch((cause: unknown) => {
      this.logger.warn(`Could not remove file ${key}: ${String(cause)}`);
    });
  }

  private where(storeId: string, productId: string, imageId: string) {
    return and(
      eq(productImages.storeId, storeId),
      eq(productImages.productId, productId),
      eq(productImages.id, imageId),
    );
  }

  private async load(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<ProductImage[]> {
    const rows = await tx
      .select()
      .from(productImages)
      .where(
        and(
          eq(productImages.storeId, storeId),
          eq(productImages.productId, productId),
        ),
      )
      .orderBy(asc(productImages.position), asc(productImages.createdAt));
    return rows.map(toImage);
  }
}
