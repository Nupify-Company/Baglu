import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';

/** Products of a store. */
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
}
