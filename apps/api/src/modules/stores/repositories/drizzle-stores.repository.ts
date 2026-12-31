import { Injectable } from '@nestjs/common';
import { isUniqueViolation } from '../../../common/http/db-errors.js';
import { storeSettings, stores } from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import {
  DuplicateStoreSlugError,
  type NewStore,
  StoresRepository,
} from './stores.repository.js';

@Injectable()
export class DrizzleStoresRepository extends StoresRepository {
  async create(tx: TenantTransaction, store: NewStore): Promise<void> {
    try {
      await tx.insert(stores).values(store);
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateStoreSlugError();
      throw error;
    }
    await tx.insert(storeSettings).values({ storeId: store.id });
  }
}
