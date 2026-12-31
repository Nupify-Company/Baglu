import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { setRequestStore } from '../observability/request-context.js';
import { DatabaseService } from '../../database/database.service.js';
import type * as schema from '../../database/schema/index.js';

export type TenantTransaction = Parameters<
  Parameters<NodePgDatabase<typeof schema>['transaction']>[0]
>[0];

export interface TenantScope {
  storeId?: string;
  userId?: string;
  /** Cross-store access for the platform team. Never set from a request. */
  platformAdminId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The only way to read or write tenant tables. The scope is applied with
 * set_config(..., true), so it lasts for one transaction and cannot leak to the
 * next user of a pooled connection. Row-level security does the filtering.
 */
@Injectable()
export class TenantDatabase {
  constructor(private readonly database: DatabaseService) {}

  run<T>(
    scope: TenantScope,
    work: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    for (const value of [scope.storeId, scope.userId, scope.platformAdminId]) {
      if (value !== undefined && !UUID.test(value)) {
        throw new Error('Tenant scope must contain UUIDs');
      }
    }
    if (scope.storeId) setRequestStore(scope.storeId.toLowerCase());
    return this.database.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.current_store_id', ${scope.storeId ?? ''}, true),
                   set_config('app.current_user_id', ${scope.userId ?? ''}, true),
                   set_config('app.platform_admin_id', ${scope.platformAdminId ?? ''}, true)`,
      );
      return work(tx);
    });
  }

  /**
   * For anonymous storefront reads. Resolves an ACTIVE store by its public slug
   * and, when found, scopes the rest of the transaction to it. Resolves to null
   * for an unknown, inactive or suspended store, so the caller answers 404
   * without revealing which of those it was.
   */
  runPublic<T>(
    slug: string,
    work: (tx: TenantTransaction, storeId: string) => Promise<T>,
  ): Promise<T | null> {
    return this.database.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.public_store_slug', ${slug.toLowerCase()}, true)`,
      );
      const found = await tx.execute<{ id: string }>(
        sql`SELECT id FROM stores WHERE slug = ${slug.toLowerCase()}`,
      );
      const storeId = found.rows[0]?.id;
      if (!storeId) return null;
      setRequestStore(storeId);
      await tx.execute(
        sql`SELECT set_config('app.current_store_id', ${storeId}, true)`,
      );
      return work(tx, storeId);
    });
  }
}
