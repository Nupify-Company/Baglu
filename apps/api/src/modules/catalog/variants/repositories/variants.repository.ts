import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';

export interface VariantOption {
  groupId: string;
  groupName: string;
  valueId: string;
  value: string;
}

export interface Variant {
  id: string;
  productId: string;
  sku: string | null;
  stockQuantity: number;
  priceOverrideCents: number | null;
  isActive: boolean;
  options: VariantOption[];
}

export interface NewVariant {
  productId: string;
  sku?: string | null;
  combinationKey: string;
  priceOverrideCents?: number | null;
  isActive?: boolean;
}

export type VariantChanges = Partial<
  Pick<Variant, 'sku' | 'priceOverrideCents' | 'isActive'>
>;

export class DuplicateSkuError extends Error {}
export class DuplicateCombinationError extends Error {}

/** The sellable versions of a product (size, colour and so on). */
export abstract class VariantsRepository {
  /** Every variant of a product with its options, ordered for display. */
  abstract list(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<Variant[]>;

  /** @throws DuplicateSkuError, DuplicateCombinationError */
  abstract create(
    tx: TenantTransaction,
    storeId: string,
    data: NewVariant,
  ): Promise<string>;

  abstract addOptions(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
    picks: { groupId: string; valueId: string }[],
  ): Promise<void>;

  /** The group each of these option values belongs to. */
  abstract groupOfEachValue(
    tx: TenantTransaction,
    storeId: string,
    valueIds: string[],
  ): Promise<{ groupId: string; valueId: string }[]>;

  /** @returns false when the variant does not exist on this product. */
  abstract update(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    variantId: string,
    changes: VariantChanges,
  ): Promise<boolean>;

  /** True when the variant exists on the product; its row is then locked. */
  abstract lock(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    variantId: string,
  ): Promise<boolean>;

  /** True when the product has at least one active variant. */
  abstract hasActive(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<boolean>;

  abstract hasStockMovements(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
  ): Promise<boolean>;

  abstract hasOrders(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
  ): Promise<boolean>;

  abstract delete(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    variantId: string,
  ): Promise<void>;
}
