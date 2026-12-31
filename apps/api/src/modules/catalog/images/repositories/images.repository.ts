import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';

export interface ProductImage {
  id: string;
  productId: string;
  url: string;
  altText: string | null;
  position: number;
  isPrimary: boolean;
  createdAt: Date;
}

export interface NewImage {
  productId: string;
  storageKey: string;
  url: string;
  altText: string | null;
  position: number;
  isPrimary: boolean;
  sizeBytes: number;
}

/** The pictures of a product. A product has at most one primary picture. */
export abstract class ImagesRepository {
  /** Ordered by position. */
  abstract list(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<ProductImage[]>;

  abstract find(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    imageId: string,
  ): Promise<(ProductImage & { storageKey: string }) | undefined>;

  abstract add(
    tx: TenantTransaction,
    storeId: string,
    data: NewImage,
  ): Promise<ProductImage>;

  abstract update(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    imageId: string,
    changes: { altText?: string | null; position?: number },
  ): Promise<void>;

  /** Releases the current primary picture, then takes this one. */
  abstract makePrimary(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    imageId: string,
  ): Promise<void>;

  /** The first remaining picture becomes the primary one. */
  abstract promoteFirst(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<void>;

  abstract delete(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    imageId: string,
  ): Promise<void>;
}
