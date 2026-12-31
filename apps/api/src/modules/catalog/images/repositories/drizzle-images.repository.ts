import { Injectable } from '@nestjs/common';
import { and, asc, eq, ne } from 'drizzle-orm';
import { productImages } from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import {
  ImagesRepository,
  type NewImage,
  type ProductImage,
} from './images.repository.js';

const toImage = (row: typeof productImages.$inferSelect): ProductImage => ({
  id: row.id,
  productId: row.productId,
  url: row.url,
  altText: row.altText,
  position: row.position,
  isPrimary: row.isPrimary,
  createdAt: row.createdAt,
});

const imageOf = (storeId: string, productId: string, imageId: string) =>
  and(
    eq(productImages.storeId, storeId),
    eq(productImages.productId, productId),
    eq(productImages.id, imageId),
  );

@Injectable()
export class DrizzleImagesRepository extends ImagesRepository {
  async list(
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

  async find(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    imageId: string,
  ) {
    const [row] = await tx
      .select()
      .from(productImages)
      .where(imageOf(storeId, productId, imageId))
      .limit(1);
    return row && { ...toImage(row), storageKey: row.storageKey };
  }

  async add(
    tx: TenantTransaction,
    storeId: string,
    data: NewImage,
  ): Promise<ProductImage> {
    const [row] = await tx
      .insert(productImages)
      .values({ storeId, ...data })
      .returning();
    return toImage(row!);
  }

  async update(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    imageId: string,
    changes: { altText?: string | null; position?: number },
  ): Promise<void> {
    await tx
      .update(productImages)
      .set(changes)
      .where(imageOf(storeId, productId, imageId));
  }

  async makePrimary(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    imageId: string,
  ): Promise<void> {
    // The partial unique index allows one primary: release before taking.
    await tx
      .update(productImages)
      .set({ isPrimary: false })
      .where(
        and(
          eq(productImages.storeId, storeId),
          eq(productImages.productId, productId),
          ne(productImages.id, imageId),
        ),
      );
    await tx
      .update(productImages)
      .set({ isPrimary: true })
      .where(imageOf(storeId, productId, imageId));
  }

  async promoteFirst(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<void> {
    const [next] = await tx
      .select({ id: productImages.id })
      .from(productImages)
      .where(
        and(
          eq(productImages.storeId, storeId),
          eq(productImages.productId, productId),
        ),
      )
      .orderBy(asc(productImages.position), asc(productImages.createdAt))
      .limit(1);
    if (next) {
      await tx
        .update(productImages)
        .set({ isPrimary: true })
        .where(imageOf(storeId, productId, next.id));
    }
  }

  async delete(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    imageId: string,
  ): Promise<void> {
    await tx.delete(productImages).where(imageOf(storeId, productId, imageId));
  }
}
