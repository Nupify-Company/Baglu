import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { pageOffset, type Page } from '../../../../common/http/pagination.js';
import {
  categories,
  productCategories,
  productImages,
  productVariants,
  products,
  storeBanners,
  storeSettings,
  stores,
} from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import {
  allOf,
  productFilters,
} from '../../products/repositories/product-filters.js';
import {
  type PublicCategoryRecord,
  PublicCatalogRepository,
  type PublicProductQuery,
  type PublicProductRecord,
  type PublicProductSummary,
  type PublicStoreRecord,
} from './public-catalog.repository.js';

@Injectable()
export class DrizzlePublicCatalogRepository extends PublicCatalogRepository {
  async findStore(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<PublicStoreRecord> {
    const [store] = await tx
      .select({
        name: stores.name,
        slug: stores.slug,
        storeType: stores.storeType,
        phone: stores.phone,
        email: stores.email,
      })
      .from(stores)
      .where(eq(stores.id, storeId))
      .limit(1);
    const [settings] = await tx
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.storeId, storeId))
      .limit(1);
    const banners = await tx
      .select({
        title: storeBanners.title,
        imageUrl: storeBanners.imageUrl,
        targetUrl: storeBanners.targetUrl,
      })
      .from(storeBanners)
      .where(
        and(eq(storeBanners.storeId, storeId), eq(storeBanners.isActive, true)),
      )
      .orderBy(asc(storeBanners.position), asc(storeBanners.id));
    return { store: store!, settings, banners };
  }

  listCategories(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<PublicCategoryRecord[]> {
    return tx
      .select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
        description: categories.description,
        productCount: sql<number>`(
          SELECT count(*)::int FROM product_categories pc
          JOIN products p ON p.store_id = pc.store_id AND p.id = pc.product_id
          WHERE pc.store_id = ${storeId} AND pc.category_id = "categories"."id"
            AND p.status = 'ACTIVE' AND p.deleted_at IS NULL
        )`,
      })
      .from(categories)
      .where(
        and(eq(categories.storeId, storeId), eq(categories.isActive, true)),
      )
      .orderBy(asc(categories.position), asc(categories.name));
  }

  async findCategoryId(
    tx: TenantTransaction,
    storeId: string,
    slug: string,
  ): Promise<string | undefined> {
    const [category] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.storeId, storeId),
          eq(categories.slug, slug),
          eq(categories.isActive, true),
        ),
      )
      .limit(1);
    return category?.id;
  }

  async listProducts(
    tx: TenantTransaction,
    storeId: string,
    query: PublicProductQuery,
  ): Promise<Page<PublicProductSummary>> {
    const where = allOf(productFilters(storeId, query, { publicOnly: true }));
    const column = {
      createdAt: products.createdAt,
      name: products.name,
      price: products.priceCents,
    }[query.sort];
    const direction = query.order === 'asc' ? asc : desc;
    const [{ total }] = await tx
      .select({ total: count() })
      .from(products)
      .where(where);
    const rows = await tx
      .select()
      .from(products)
      .where(where)
      .orderBy(direction(column), asc(products.id))
      .limit(query.pageSize)
      .offset(pageOffset(query));
    const items = await this.summaries(tx, storeId, rows);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async findProduct(
    tx: TenantTransaction,
    storeId: string,
    productSlug: string,
  ): Promise<PublicProductRecord | undefined> {
    const [row] = await tx
      .select()
      .from(products)
      .where(
        and(
          eq(products.storeId, storeId),
          eq(products.slug, productSlug),
          eq(products.status, 'ACTIVE'),
          isNull(products.deletedAt),
        ),
      )
      .limit(1);
    if (!row) return undefined;
    const [summary] = await this.summaries(tx, storeId, [row]);
    const images = await tx
      .select({
        url: productImages.url,
        altText: productImages.altText,
        isPrimary: productImages.isPrimary,
      })
      .from(productImages)
      .where(
        and(
          eq(productImages.storeId, storeId),
          eq(productImages.productId, row.id),
        ),
      )
      .orderBy(asc(productImages.position), asc(productImages.createdAt));
    const productCats = await tx
      .select({
        id: categories.id,
        name: categories.name,
        slug: categories.slug,
      })
      .from(productCategories)
      .innerJoin(
        categories,
        and(
          eq(categories.storeId, productCategories.storeId),
          eq(categories.id, productCategories.categoryId),
        ),
      )
      .where(
        and(
          eq(productCategories.storeId, storeId),
          eq(productCategories.productId, row.id),
          eq(categories.isActive, true),
        ),
      )
      .orderBy(asc(categories.position));
    return {
      summary: summary!,
      description: row.description,
      warranty: row.warranty,
      attributes: row.attributes,
      priceCents: row.priceCents,
      categories: productCats,
      images,
    };
  }

  private async summaries(
    tx: TenantTransaction,
    storeId: string,
    rows: (typeof products.$inferSelect)[],
  ): Promise<PublicProductSummary[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const images = await tx
      .select({ productId: productImages.productId, url: productImages.url })
      .from(productImages)
      .where(
        and(
          eq(productImages.storeId, storeId),
          eq(productImages.isPrimary, true),
          inArray(productImages.productId, ids),
        ),
      );
    const stock = await tx
      .select({
        productId: productVariants.productId,
        available: sql<boolean>`bool_or(${productVariants.isActive} AND ${productVariants.stockQuantity} > 0)`,
      })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.storeId, storeId),
          inArray(productVariants.productId, ids),
        ),
      )
      .groupBy(productVariants.productId);
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      brand: row.brand,
      priceCents: row.priceCents,
      priceOnRequest: row.priceOnRequest,
      compareAtPriceCents: row.compareAtPriceCents,
      condition: row.condition,
      isFeatured: row.isFeatured,
      imageUrl: images.find((i) => i.productId === row.id)?.url ?? null,
      available: stock.find((s) => s.productId === row.id)?.available ?? false,
    }));
  }
}
