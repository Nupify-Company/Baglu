import type { Page } from '../../../../common/http/pagination.js';
import type { OpeningDay } from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import type { ProductFilter } from '../../products/repositories/products.repository.js';

export interface PublicStoreRecord {
  store: {
    name: string;
    slug: string;
    storeType: string;
    phone: string | null;
    email: string | null;
  };
  settings:
    | {
        whatsappNumber: string | null;
        instagramUrl: string | null;
        logoUrl: string | null;
        faviconUrl: string | null;
        primaryColor: string | null;
        secondaryColor: string | null;
        accentColor: string | null;
        backgroundColor: string | null;
        textColor: string | null;
        description: string | null;
        themeConfig: Record<string, unknown>;
        paymentMethods: string[];
        deliveryInfo: string | null;
        openingHours: OpeningDay[] | null;
      }
    | undefined;
  banners: {
    title: string | null;
    imageUrl: string;
    targetUrl: string | null;
  }[];
}

export interface PublicCategoryRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  /** Active products only. */
  productCount: number;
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

export interface PublicProductRecord {
  summary: PublicProductSummary;
  description: string | null;
  warranty: string | null;
  attributes: Record<string, string | number | boolean>;
  priceCents: number | null;
  categories: { id: string; name: string; slug: string }[];
  images: { url: string; altText: string | null; isPrimary: boolean }[];
}

export interface PublicProductQuery extends Omit<ProductFilter, 'status'> {
  sort: 'createdAt' | 'name' | 'price';
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

/**
 * What an anonymous visitor may read. Everything is limited to ACTIVE,
 * not-deleted products, and nothing administrative is ever returned.
 */
export abstract class PublicCatalogRepository {
  abstract findStore(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<PublicStoreRecord>;

  abstract listCategories(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<PublicCategoryRecord[]>;

  /** An active category's id by its slug. */
  abstract findCategoryId(
    tx: TenantTransaction,
    storeId: string,
    slug: string,
  ): Promise<string | undefined>;

  abstract listProducts(
    tx: TenantTransaction,
    storeId: string,
    query: PublicProductQuery,
  ): Promise<Page<PublicProductSummary>>;

  abstract findProduct(
    tx: TenantTransaction,
    storeId: string,
    productSlug: string,
  ): Promise<PublicProductRecord | undefined>;
}
