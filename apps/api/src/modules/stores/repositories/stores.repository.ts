import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';

export interface NewStore {
  id: string;
  name: string;
  slug: string;
  storeType: 'APPAREL_FOOTWEAR' | 'ELECTRONICS' | 'PERFUME';
}

export class DuplicateStoreSlugError extends Error {}

/** The stores themselves. */
export abstract class StoresRepository {
  /**
   * Creates the store together with its empty settings row.
   * @throws DuplicateStoreSlugError when the slug is taken.
   */
  abstract create(tx: TenantTransaction, store: NewStore): Promise<void>;
}
