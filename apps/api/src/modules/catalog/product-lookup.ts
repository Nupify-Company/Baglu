import { NotFoundException } from '@nestjs/common';
import type { TenantTransaction } from '../tenancy/tenant-database.service.js';
import type { ProductsRepository } from './products/repositories/products.repository.js';

/**
 * Makes sure the product exists in this store and is not deleted, and locks it
 * for the rest of the transaction so its structure cannot change underneath.
 */
export async function lockProduct(
  products: ProductsRepository,
  tx: TenantTransaction,
  storeId: string,
  productId: string,
): Promise<void> {
  if (!(await products.lockActive(tx, storeId, productId))) {
    throw new NotFoundException('Product not found');
  }
}
