import type { Page } from '../../../../common/http/pagination.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';

export type ProductStatus = 'DRAFT' | 'ACTIVE' | 'HIDDEN';
export type ProductAttributes = Record<string, string | number | boolean>;

export interface ProductRow {
  id: string;
  storeId: string;
  name: string;
  slug: string;
  description: string | null;
  brand: string | null;
  sku: string | null;
  condition: 'NEW' | 'USED';
  warranty: string | null;
  priceCents: number | null;
  priceOnRequest: boolean;
  compareAtPriceCents: number | null;
  attributes: ProductAttributes;
  status: ProductStatus;
  isFeatured: boolean;
  moderationHold: boolean;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type Product = ProductRow & { categoryIds: string[] };

export interface NewProduct {
  name: string;
  slug: string;
  description?: string | null;
  brand?: string | null;
  sku?: string | null;
  condition?: 'NEW' | 'USED';
  warranty?: string | null;
  priceCents: number | null;
  priceOnRequest: boolean;
  compareAtPriceCents: number | null;
  attributes: ProductAttributes;
  isFeatured?: boolean;
}

export type ProductChanges = Partial<NewProduct>;

export interface ProductFilter {
  q?: string;
  status?: ProductStatus;
  categoryId?: string;
  brand?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  available?: boolean;
  featured?: boolean;
  /** "Group:Value" pairs, e.g. "Cor:Azul". Values of one group are alternatives. */
  options?: string[];
}

export interface ProductQuery extends ProductFilter {
  sort: 'createdAt' | 'name' | 'price';
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export class DuplicateProductSlugError extends Error {}
export class DuplicateProductSkuError extends Error {}
export class UnknownCategoryError extends Error {}

/** Products of a store. Deleted products behave as if they never existed. */
export abstract class ProductsRepository {
  /**
   * True when the product exists in this store and is not deleted; the row is
   * then locked for the rest of the transaction, so its structure cannot change
   * underneath.
   */
  abstract lockActive(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<boolean>;

  /** @throws DuplicateProductSlugError, DuplicateProductSkuError */
  abstract create(
    tx: TenantTransaction,
    storeId: string,
    data: NewProduct,
  ): Promise<ProductRow>;

  abstract findById(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    options?: { lock?: boolean },
  ): Promise<ProductRow | undefined>;

  /** The product with its category ids. */
  abstract findWithCategories(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<Product | undefined>;

  /** @throws DuplicateProductSlugError, DuplicateProductSkuError */
  abstract update(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    changes: ProductChanges,
  ): Promise<ProductRow>;

  abstract list(
    tx: TenantTransaction,
    storeId: string,
    query: ProductQuery,
  ): Promise<Page<Product>>;

  abstract setStatus(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    status: ProductStatus,
  ): Promise<void>;

  /**
   * Hides the product and its variants and releases its slug and SKUs so the
   * store can reuse them. Rows and stock history stay.
   */
  abstract softDelete(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void>;

  abstract categoryIdsOf(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<string[]>;

  /**
   * Replaces the product's categories and returns their ids, sorted.
   * @throws UnknownCategoryError when an id is not a category of the store.
   */
  abstract replaceCategories(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    categoryIds: string[],
  ): Promise<string[]>;
}
