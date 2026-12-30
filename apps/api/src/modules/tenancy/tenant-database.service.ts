import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DatabaseService } from '../../database/database.service.js';
import type * as schema from '../../database/schema/index.js';

export type TenantTransaction = Parameters<
  Parameters<NodePgDatabase<typeof schema>['transaction']>[0]
>[0];

export interface TenantScope {
  storeId?: string;
  userId?: string;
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
    for (const value of [scope.storeId, scope.userId]) {
      if (value !== undefined && !UUID.test(value)) {
        throw new Error('Tenant scope must contain UUIDs');
      }
    }
    return this.database.db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.current_store_id', ${scope.storeId ?? ''}, true),
                   set_config('app.current_user_id', ${scope.userId ?? ''}, true)`,
      );
      return work(tx);
    });
  }
}
