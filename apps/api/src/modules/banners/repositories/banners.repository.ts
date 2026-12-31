import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';

export interface Banner {
  id: string;
  title: string | null;
  imageUrl: string;
  targetUrl: string | null;
  position: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewBanner {
  title: string | null;
  imageUrl: string;
  targetUrl: string | null;
  position: number;
}

export interface BannerChanges {
  title?: string | null;
  imageUrl?: string;
  targetUrl?: string | null;
  isActive?: boolean;
  position?: number;
}

/** The banners of a store's front page. */
export abstract class BannersRepository {
  /** In display order. */
  abstract list(tx: TenantTransaction, storeId: string): Promise<Banner[]>;

  abstract find(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<Banner | undefined>;

  abstract create(
    tx: TenantTransaction,
    storeId: string,
    data: NewBanner,
  ): Promise<Banner>;

  abstract update(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    changes: BannerChanges,
  ): Promise<Banner | undefined>;

  abstract delete(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void>;
}
