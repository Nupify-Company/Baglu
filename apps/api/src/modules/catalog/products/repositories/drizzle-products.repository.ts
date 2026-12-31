import { Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { products } from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import { ProductsRepository } from './products.repository.js';

@Injectable()
export class DrizzleProductsRepository extends ProductsRepository {
  async lockActive(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<boolean> {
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
    return product !== undefined;
  }
}
