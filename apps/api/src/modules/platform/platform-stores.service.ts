import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { type Page, pageOffset } from '../../common/http/pagination.js';
import {
  orders,
  platformImpersonations,
  productImages,
  products,
  stores,
} from '../../database/schema/index.js';
import { DatabaseService } from '../../database/database.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../tenancy/tenant-database.service.js';
import type {
  ListPlatformProductsQueryDto,
  ListPlatformStoresQueryDto,
} from './dto/platform.dto.js';
import type { PlatformPrincipal } from './platform-session.service.js';
import { ErrorTracker } from '../observability/error-tracker.js';

export const STORE_NOT_FOUND = 'Store not found';

export interface PlatformStore {
  id: string;
  name: string;
  slug: string;
  storeType: string;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
  plan: string;
  createdAt: Date;
}

export interface StoreHealth {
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
  errors: { last24Hours: number; lastAt: Date | null; note: string };
}

const columns = {
  id: stores.id,
  name: stores.name,
  slug: stores.slug,
  storeType: stores.storeType,
  status: stores.status,
  plan: stores.plan,
  createdAt: stores.createdAt,
};

@Injectable()
export class PlatformStoresService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
    private readonly errors: ErrorTracker,
  ) {}

  list(
    admin: PlatformPrincipal,
    query: ListPlatformStoresQueryDto,
  ): Promise<Page<PlatformStore>> {
    return this.run(admin, async (tx) => {
      const filters: SQL[] = [];
      if (query.status) filters.push(eq(stores.status, query.status));
      if (query.plan) filters.push(eq(stores.plan, query.plan));
      if (query.q) {
        const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        filters.push(or(ilike(stores.name, like), ilike(stores.slug, like))!);
      }
      const where = filters.length ? and(...filters) : undefined;
      const [{ total }] = await tx
        .select({ total: count() })
        .from(stores)
        .where(where);
      const items = await tx
        .select(columns)
        .from(stores)
        .where(where)
        .orderBy(desc(stores.createdAt), desc(stores.id))
        .limit(query.pageSize)
        .offset(pageOffset(query));
      return { items, page: query.page, pageSize: query.pageSize, total };
    });
  }

  get(
    admin: PlatformPrincipal,
    id: string,
  ): Promise<PlatformStore & { health: StoreHealth }> {
    return this.run(admin, async (tx) => {
      const store = await this.find(tx, id);
      return { ...store, health: await this.health(tx, id) };
    });
  }

  suspend(admin: PlatformPrincipal, id: string, reason: string) {
    return this.setStatus(
      admin,
      id,
      'SUSPENDED',
      'platform.store.suspend',
      reason,
    );
  }

  reactivate(admin: PlatformPrincipal, id: string, reason: string) {
    return this.setStatus(
      admin,
      id,
      'ACTIVE',
      'platform.store.reactivate',
      reason,
    );
  }

  changePlan(admin: PlatformPrincipal, id: string, plan: string) {
    return this.run(admin, async (tx) => {
      const before = await this.find(tx, id);
      await tx
        .update(stores)
        .set({ plan, updatedAt: sql`now()` })
        .where(eq(stores.id, id));
      await this.record(tx, admin, id, 'platform.store.plan', {
        from: before.plan,
        to: plan,
      });
      return this.find(tx, id);
    });
  }

  listProducts(
    admin: PlatformPrincipal,
    storeId: string,
    query: ListPlatformProductsQueryDto,
  ) {
    return this.run(admin, async (tx) => {
      await this.find(tx, storeId);
      const filters: SQL[] = [
        eq(products.storeId, storeId),
        isNull(products.deletedAt),
      ];
      if (query.status) filters.push(eq(products.status, query.status));
      if (query.q) {
        const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        filters.push(
          or(ilike(products.name, like), ilike(products.brand, like))!,
        );
      }
      const where = and(...filters);
      const [{ total }] = await tx
        .select({ total: count() })
        .from(products)
        .where(where);
      const items = await tx
        .select({
          id: products.id,
          name: products.name,
          slug: products.slug,
          brand: products.brand,
          status: products.status,
          moderationHold: products.moderationHold,
          createdAt: products.createdAt,
        })
        .from(products)
        .where(where)
        .orderBy(desc(products.createdAt), desc(products.id))
        .limit(query.pageSize)
        .offset(pageOffset(query));
      return { items, page: query.page, pageSize: query.pageSize, total };
    });
  }

  /** Takes a product off the storefront and stops the store from putting it back. */
  moderate(
    admin: PlatformPrincipal,
    storeId: string,
    productId: string,
    hold: boolean,
    reason: string,
  ) {
    return this.run(admin, async (tx) => {
      await this.find(tx, storeId);
      const [product] = await tx
        .select({
          id: products.id,
          status: products.status,
          hold: products.moderationHold,
        })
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
      if (product.hold === hold) {
        throw new ConflictException(
          hold
            ? 'The product is already taken down'
            : 'The product is not taken down',
        );
      }
      await tx
        .update(products)
        .set(
          hold
            ? { moderationHold: true, status: 'HIDDEN', updatedAt: sql`now()` }
            : { moderationHold: false, updatedAt: sql`now()` },
        )
        .where(and(eq(products.storeId, storeId), eq(products.id, productId)));
      await this.record(
        tx,
        admin,
        storeId,
        hold ? 'platform.product.take_down' : 'platform.product.release',
        { reason, previousStatus: product.status },
        { type: 'product', id: productId },
      );
    });
  }

  // ---- impersonation: read-only, time-boxed, on record ----------------------

  startImpersonation(
    admin: PlatformPrincipal,
    storeId: string,
    reason: string,
    minutes: number,
  ) {
    return this.run(admin, async (tx) => {
      await this.find(tx, storeId);
      const expiresAt = new Date(Date.now() + minutes * 60_000);
      const [row] = await tx
        .insert(platformImpersonations)
        .values({ adminId: admin.adminId, storeId, reason, expiresAt })
        .returning({ id: platformImpersonations.id });
      await this.record(
        tx,
        admin,
        storeId,
        'platform.impersonation.start',
        { reason, minutes },
        { type: 'impersonation', id: row!.id },
      );
      return { id: row!.id, storeId, expiresAt };
    });
  }

  endImpersonation(admin: PlatformPrincipal, id: string) {
    return this.run(admin, async (tx) => {
      const [row] = await tx
        .update(platformImpersonations)
        .set({ endedAt: sql`now()` })
        .where(
          and(
            eq(platformImpersonations.id, id),
            eq(platformImpersonations.adminId, admin.adminId),
            isNull(platformImpersonations.endedAt),
          ),
        )
        .returning({ storeId: platformImpersonations.storeId });
      if (!row) throw new NotFoundException('Impersonation not found');
      await this.record(
        tx,
        admin,
        row.storeId,
        'platform.impersonation.end',
        {},
        {
          type: 'impersonation',
          id,
        },
      );
    });
  }

  // ---- internals -----------------------------------------------------------

  private async setStatus(
    admin: PlatformPrincipal,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
    action: string,
    reason: string,
  ) {
    return this.run(admin, async (tx) => {
      const [current] = await tx
        .select({ status: stores.status })
        .from(stores)
        .where(eq(stores.id, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException(STORE_NOT_FOUND);
      if (current.status === status) {
        throw new ConflictException(
          status === 'SUSPENDED'
            ? 'The store is already suspended'
            : 'The store is already active',
        );
      }
      if (status === 'ACTIVE' && current.status !== 'SUSPENDED') {
        throw new ConflictException(
          'Only a suspended store can be reactivated',
        );
      }
      await tx
        .update(stores)
        .set({ status, updatedAt: sql`now()` })
        .where(eq(stores.id, id));
      await this.record(tx, admin, id, action, {
        reason,
        from: current.status,
      });
      return this.find(tx, id);
    });
  }

  private async find(
    tx: TenantTransaction,
    id: string,
  ): Promise<PlatformStore> {
    const [store] = await tx
      .select(columns)
      .from(stores)
      .where(eq(stores.id, id))
      .limit(1);
    if (!store) throw new NotFoundException(STORE_NOT_FOUND);
    return store;
  }

  private async health(
    tx: TenantTransaction,
    storeId: string,
  ): Promise<StoreHealth> {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const byStatus = await tx
      .select({ status: orders.status, n: count() })
      .from(orders)
      .where(eq(orders.storeId, storeId))
      .groupBy(orders.status);
    const [recent] = await tx
      .select({ n: count() })
      .from(orders)
      .where(and(eq(orders.storeId, storeId), gte(orders.createdAt, since)));
    const [catalog] = await tx
      .select({
        total: count(),
        active: sql<number>`count(*) FILTER (WHERE ${products.status} = 'ACTIVE')::int`,
        hidden: sql<number>`count(*) FILTER (WHERE ${products.status} = 'HIDDEN')::int`,
        draft: sql<number>`count(*) FILTER (WHERE ${products.status} = 'DRAFT')::int`,
        held: sql<number>`count(*) FILTER (WHERE ${products.moderationHold})::int`,
      })
      .from(products)
      .where(and(eq(products.storeId, storeId), isNull(products.deletedAt)));
    const [images] = await tx
      .select({
        n: count(),
        bytes: sql<number>`coalesce(sum(${productImages.sizeBytes}), 0)::bigint`,
      })
      .from(productImages)
      .where(eq(productImages.storeId, storeId));
    const errors = this.errors.summary(storeId);
    return {
      orders: {
        total: byStatus.reduce((sum, row) => sum + row.n, 0),
        last30Days: recent!.n,
        byStatus: Object.fromEntries(
          byStatus.map((row) => [row.status, row.n]),
        ),
      },
      products: {
        total: catalog!.total,
        active: catalog!.active,
        hidden: catalog!.hidden,
        draft: catalog!.draft,
        held: catalog!.held,
      },
      storage: { images: images!.n, bytes: Number(images!.bytes) },
      errors: {
        last24Hours: errors.last24Hours,
        lastAt: errors.lastAt,
        note: 'Counted by this server process since it started',
      },
    };
  }

  private record(
    tx: TenantTransaction,
    admin: PlatformPrincipal,
    storeId: string,
    action: string,
    metadata: Record<string, unknown>,
    target: { type: string; id: string } = { type: 'store', id: storeId },
  ) {
    return this.audit.record(tx, {
      actor: { type: 'PLATFORM_ADMIN', id: admin.adminId, label: admin.email },
      storeId,
      action,
      target,
      metadata,
    });
  }

  private run<T>(
    admin: PlatformPrincipal,
    work: (tx: TenantTransaction) => Promise<T>,
  ) {
    return this.tenants.run({ platformAdminId: admin.adminId }, work);
  }
}
