import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { type Page, pageOffset } from '../../../common/http/pagination.js';
import {
  type OpeningDay,
  categories,
  productCategories,
  productImages,
  productVariants,
  products,
  storeBanners,
  storeSettings,
  stores,
} from '../../../database/schema/index.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../tenancy/tenant-database.service.js';
import { allOf, productFilters } from '../products/product-filters.js';
import {
  OptionsService,
  type OptionGroup,
} from '../options/options.service.js';
import { VariantsService } from '../variants/variants.service.js';
import type { PublicProductsQueryDto } from './dto/public-catalog.dto.js';

export const STORE_NOT_FOUND = 'Store not found';
export const PRODUCT_NOT_FOUND = 'Product not found';

export interface PublicStore {
  name: string;
  slug: string;
  storeType: string;
  contact: {
    phone: string | null;
    email: string | null;
    whatsappNumber: string | null;
    instagramUrl: string | null;
  };
  appearance: {
    logoUrl: string | null;
    faviconUrl: string | null;
    primaryColor: string | null;
    secondaryColor: string | null;
    accentColor: string | null;
    backgroundColor: string | null;
    textColor: string | null;
    description: string | null;
    themeConfig: Record<string, unknown>;
  };
  info: {
    paymentMethods: string[];
    deliveryInfo: string | null;
    timezone: string;
    openingHours: OpeningDay[] | null;
  };
  banners: {
    title: string | null;
    imageUrl: string;
    targetUrl: string | null;
  }[];
}

export interface PublicProductSummary {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  priceCents: number | null;
  priceOnRequest: boolean;
  compareAtPriceCents: number | null;
  condition: 'NEW' | 'USED';
  isFeatured: boolean;
  imageUrl: string | null;
  available: boolean;
}

export interface PublicProduct extends PublicProductSummary {
  description: string | null;
  warranty: string | null;
  attributes: Record<string, string | number | boolean>;
  categories: { id: string; name: string; slug: string }[];
  images: { url: string; altText: string | null; isPrimary: boolean }[];
  options: OptionGroup[];
  variants: {
    id: string;
    priceCents: number | null;
    inStock: boolean;
    options: { groupName: string; value: string }[];
  }[];
}

/**
 * What an anonymous visitor may read. Everything here is filtered to ACTIVE,
 * not-deleted products of an ACTIVE store, and nothing administrative (status,
 * SKUs, exact stock, ids of members) is ever returned.
 */
@Injectable()
export class PublicCatalogService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly options: OptionsService,
    private readonly variants: VariantsService,
  ) {}

  async getStore(slug: string): Promise<PublicStore> {
    const result = await this.tenants.runPublic(slug, async (tx, storeId) => {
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
          and(
            eq(storeBanners.storeId, storeId),
            eq(storeBanners.isActive, true),
          ),
        )
        .orderBy(asc(storeBanners.position), asc(storeBanners.id));
      return { store: store!, settings, banners };
    });
    if (!result) throw new NotFoundException(STORE_NOT_FOUND);
    const { store, settings, banners } = result;
    return {
      name: store.name,
      slug: store.slug,
      storeType: store.storeType,
      contact: {
        phone: store.phone,
        email: store.email,
        whatsappNumber: settings?.whatsappNumber ?? null,
        instagramUrl: settings?.instagramUrl ?? null,
      },
      appearance: {
        logoUrl: settings?.logoUrl ?? null,
        faviconUrl: settings?.faviconUrl ?? null,
        primaryColor: settings?.primaryColor ?? null,
        secondaryColor: settings?.secondaryColor ?? null,
        accentColor: settings?.accentColor ?? null,
        backgroundColor: settings?.backgroundColor ?? null,
        textColor: settings?.textColor ?? null,
        description: settings?.description ?? null,
        themeConfig: settings?.themeConfig ?? {},
      },
      info: {
        paymentMethods: settings?.paymentMethods ?? [],
        deliveryInfo: settings?.deliveryInfo ?? null,
        timezone: 'America/Sao_Paulo',
        openingHours: settings?.openingHours ?? null,
      },
      banners,
    };
  }

  async listCategories(slug: string) {
    const result = await this.tenants.runPublic(slug, async (tx, storeId) =>
      tx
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
        .orderBy(asc(categories.position), asc(categories.name)),
    );
    if (!result) throw new NotFoundException(STORE_NOT_FOUND);
    return result;
  }

  async listProducts(
    slug: string,
    query: PublicProductsQueryDto,
  ): Promise<Page<PublicProductSummary>> {
    const result = await this.tenants.runPublic(slug, async (tx, storeId) => {
      let categoryId: string | undefined;
      if (query.category) {
        const [category] = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(
            and(
              eq(categories.storeId, storeId),
              eq(categories.slug, query.category),
              eq(categories.isActive, true),
            ),
          )
          .limit(1);
        // An unknown category matches nothing, rather than everything.
        if (!category) {
          return {
            items: [],
            page: query.page,
            pageSize: query.pageSize,
            total: 0,
          };
        }
        categoryId = category.id;
      }
      const where = allOf(
        productFilters(
          storeId,
          {
            q: query.q,
            categoryId,
            brand: query.brand,
            minPriceCents: query.minPriceCents,
            maxPriceCents: query.maxPriceCents,
            available: query.available,
            featured: query.featured,
            options: query.option,
          },
          { publicOnly: true },
        ),
      );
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
    });
    if (!result) throw new NotFoundException(STORE_NOT_FOUND);
    return result;
  }

  async getProduct(slug: string, productSlug: string): Promise<PublicProduct> {
    const found = await this.tenants.runPublic(slug, async (tx, storeId) => {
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
      const groups = await this.options.loadGroups(tx, storeId, row.id);
      const allVariants = await this.variants.load(tx, storeId, row.id);
      const active = allVariants.filter((variant) => variant.isActive);
      // Show only the option values some active variant really offers.
      const offered = new Set(
        active.flatMap((variant) => variant.options.map((o) => o.valueId)),
      );
      const options = groups
        .map((group) => ({
          ...group,
          values: group.values.filter((value) => offered.has(value.id)),
        }))
        .filter((group) => group.values.length > 0);
      return {
        ...summary!,
        description: row.description,
        warranty: row.warranty,
        attributes: row.attributes,
        categories: productCats,
        images,
        options,
        variants: active.map((variant) => ({
          id: variant.id,
          priceCents: variant.priceOverrideCents ?? row.priceCents,
          inStock: variant.stockQuantity > 0,
          options: variant.options.map(({ groupName, value }) => ({
            groupName,
            value,
          })),
        })),
      };
    });
    if (found === null) throw new NotFoundException(STORE_NOT_FOUND);
    if (!found) throw new NotFoundException(PRODUCT_NOT_FOUND);
    return found;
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
