import { Injectable, NotFoundException } from '@nestjs/common';
import type { Page } from '../../../common/http/pagination.js';
import type { OpeningDay } from '../../../database/schema/index.js';
import { TenantDatabase } from '../../tenancy/tenant-database.service.js';
import {
  type OptionGroup,
  OptionsService,
} from '../options/options.service.js';
import { VariantsService } from '../variants/variants.service.js';
import type { PublicProductsQueryDto } from './dto/public-catalog.dto.js';
import {
  PublicCatalogRepository,
  type PublicProductSummary,
} from './repositories/public-catalog.repository.js';

export type { PublicProductSummary };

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
    private readonly catalog: PublicCatalogRepository,
    private readonly options: OptionsService,
    private readonly variants: VariantsService,
  ) {}

  async getStore(slug: string): Promise<PublicStore> {
    const result = await this.tenants.runPublic(slug, (tx, storeId) =>
      this.catalog.findStore(tx, storeId),
    );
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
    const result = await this.tenants.runPublic(slug, (tx, storeId) =>
      this.catalog.listCategories(tx, storeId),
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
        categoryId = await this.catalog.findCategoryId(
          tx,
          storeId,
          query.category,
        );
        // An unknown category matches nothing, rather than everything.
        if (!categoryId) {
          return {
            items: [],
            page: query.page,
            pageSize: query.pageSize,
            total: 0,
          };
        }
      }
      return this.catalog.listProducts(tx, storeId, {
        q: query.q,
        categoryId,
        brand: query.brand,
        minPriceCents: query.minPriceCents,
        maxPriceCents: query.maxPriceCents,
        available: query.available,
        featured: query.featured,
        options: query.option,
        sort: query.sort,
        order: query.order,
        page: query.page,
        pageSize: query.pageSize,
      });
    });
    if (!result) throw new NotFoundException(STORE_NOT_FOUND);
    return result;
  }

  async getProduct(slug: string, productSlug: string): Promise<PublicProduct> {
    const found = await this.tenants.runPublic(slug, async (tx, storeId) => {
      const record = await this.catalog.findProduct(tx, storeId, productSlug);
      if (!record) return undefined;
      const productId = record.summary.id;
      const groups = await this.options.loadGroups(tx, storeId, productId);
      const allVariants = await this.variants.load(tx, storeId, productId);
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
        ...record.summary,
        description: record.description,
        warranty: record.warranty,
        attributes: record.attributes,
        categories: record.categories,
        images: record.images,
        options,
        variants: active.map((variant) => ({
          id: variant.id,
          priceCents: variant.priceOverrideCents ?? record.priceCents,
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
}
