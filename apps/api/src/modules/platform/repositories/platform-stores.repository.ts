import type { Page } from '../../../common/http/pagination.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';

export type StoreStatus = 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';

export interface PlatformStore {
  id: string;
  name: string;
  slug: string;
  storeType: string;
  status: StoreStatus;
  plan: string;
  createdAt: Date;
}

export interface StoreCounts {
  orders: {
    total: number;
    last30Days: number;
    byStatus: Record<string, number>;
  };
  products: {
    total: number;
    active: number;
    hidden: number;
    draft: number;
    held: number;
  };
  storage: { images: number; bytes: number };
}

export interface PlatformProduct {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'HIDDEN';
  moderationHold: boolean;
  createdAt: Date;
}

/** The platform's view across every store. Runs as a platform admin. */
export abstract class PlatformStoresRepository {
  abstract list(
    tx: TenantTransaction,
    filter: {
      status?: StoreStatus;
      plan?: string;
      q?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<Page<PlatformStore>>;

  abstract find(
    tx: TenantTransaction,
    id: string,
  ): Promise<PlatformStore | undefined>;

  /** The status of the store, with its row locked until the transaction ends. */
  abstract lockStatus(
    tx: TenantTransaction,
    id: string,
  ): Promise<StoreStatus | undefined>;

  abstract setStatus(
    tx: TenantTransaction,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
  ): Promise<void>;

  abstract setPlan(
    tx: TenantTransaction,
    id: string,
    plan: string,
  ): Promise<void>;

  abstract counts(tx: TenantTransaction, storeId: string): Promise<StoreCounts>;

  abstract listProducts(
    tx: TenantTransaction,
    storeId: string,
    filter: {
      status?: 'DRAFT' | 'ACTIVE' | 'HIDDEN';
      q?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<Page<PlatformProduct>>;

  /** The product's moderation state, with its row locked. */
  abstract lockProductForModeration(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<
    { status: 'DRAFT' | 'ACTIVE' | 'HIDDEN'; hold: boolean } | undefined
  >;

  /** Taking a product down also hides it; releasing keeps it hidden. */
  abstract setModerationHold(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    hold: boolean,
  ): Promise<void>;

  abstract startImpersonation(
    tx: TenantTransaction,
    data: {
      adminId: string;
      storeId: string;
      reason: string;
      expiresAt: Date;
    },
  ): Promise<string>;

  /** The store of the impersonation, or undefined if it is not this admin's running one. */
  abstract endImpersonation(
    tx: TenantTransaction,
    id: string,
    adminId: string,
  ): Promise<string | undefined>;
}
