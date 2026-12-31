import { NotFoundException } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { products } from '../../database/schema/index.js';
import type { TenantTransaction } from '../tenancy/tenant-database.service.js';

/**
 * Makes sure the product exists in this store and is not deleted, and locks it
 * for the rest of the transaction so its structure cannot change underneath.
 */
export async function lockProduct(
  tx: TenantTransaction,
  storeId: string,
  productId: string,
): Promise<void> {
  const [product] = await tx
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.storeId, storeId),
        eq(products.id, productId),
        isNull(products.deletedAt),
      ),
    )
    .for('update')
    .limit(1);
  if (!product) throw new NotFoundException('Product not found');
}
