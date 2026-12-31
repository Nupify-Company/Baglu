import { Injectable } from '@nestjs/common';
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
import { pageOffset, type Page } from '../../../common/http/pagination.js';
import {
  orders,
  platformImpersonations,
  productImages,
  products,
  stores,
} from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import {
  type PlatformProduct,
  type PlatformStore,
  PlatformStoresRepository,
  type StoreCounts,
  type StoreStatus,
} from './platform-stores.repository.js';

const columns = {
  id: stores.id,
  name: stores.name,
  slug: stores.slug,
  storeType: stores.storeType,
  status: stores.status,
  plan: stores.plan,
  createdAt: stores.createdAt,
};

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

const productOf = (storeId: string, productId: string) =>
  and(
    eq(products.storeId, storeId),
    eq(products.id, productId),
    isNull(products.deletedAt),
  );

@Injectable()
export class DrizzlePlatformStoresRepository extends PlatformStoresRepository {
  async list(
    tx: TenantTransaction,
    filter: {
      status?: StoreStatus;
      plan?: string;
      q?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<Page<PlatformStore>> {
    const filters: SQL[] = [];
    if (filter.status) filters.push(eq(stores.status, filter.status));
    if (filter.plan) filters.push(eq(stores.plan, filter.plan));
    if (filter.q) {
      const like = `%${escapeLike(filter.q)}%`;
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
      .limit(filter.pageSize)
      .offset(pageOffset(filter));
    return { items, page: filter.page, pageSize: filter.pageSize, total };
  }

  async find(
    tx: TenantTransaction,
    id: string,
  ): Promise<PlatformStore | undefined> {
    const [store] = await tx
      .select(columns)
      .from(stores)
      .where(eq(stores.id, id))
      .limit(1);
    return store;
  }

  async lockStatus(
    tx: TenantTransaction,
    id: string,
  ): Promise<StoreStatus | undefined> {
    const [current] = await tx
      .select({ status: stores.status })
      .from(stores)
      .where(eq(stores.id, id))
      .for('update')
      .limit(1);
    return current?.status;
  }

  async setStatus(
    tx: TenantTransaction,
    id: string,
    status: 'ACTIVE' | 'SUSPENDED',
  ): Promise<void> {
    await tx
      .update(stores)
      .set({ status, updatedAt: sql`now()` })
      .where(eq(stores.id, id));
  }

  async setPlan(
    tx: TenantTransaction,
    id: string,
    plan: string,
  ): Promise<void> {
    await tx
      .update(stores)
      .set({ plan, updatedAt: sql`now()` })
      .where(eq(stores.id, id));
  }

  async counts(tx: TenantTransaction, storeId: string): Promise<StoreCounts> {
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
    };
  }

  async listProducts(
    tx: TenantTransaction,
    storeId: string,
    filter: {
      status?: 'DRAFT' | 'ACTIVE' | 'HIDDEN';
      q?: string;
      page: number;
      pageSize: number;
    },
  ): Promise<Page<PlatformProduct>> {
    const filters: SQL[] = [
      eq(products.storeId, storeId),
      isNull(products.deletedAt),
    ];
    if (filter.status) filters.push(eq(products.status, filter.status));
    if (filter.q) {
      const like = `%${escapeLike(filter.q)}%`;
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
      .limit(filter.pageSize)
      .offset(pageOffset(filter));
    return { items, page: filter.page, pageSize: filter.pageSize, total };
  }

  async lockProductForModeration(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ) {
    const [product] = await tx
      .select({ status: products.status, hold: products.moderationHold })
      .from(products)
      .where(productOf(storeId, productId))
      .for('update')
      .limit(1);
    return product;
  }

  async setModerationHold(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    hold: boolean,
  ): Promise<void> {
    await tx
      .update(products)
      .set(
        hold
          ? { moderationHold: true, status: 'HIDDEN', updatedAt: sql`now()` }
          : { moderationHold: false, updatedAt: sql`now()` },
      )
      .where(and(eq(products.storeId, storeId), eq(products.id, productId)));
  }

  async startImpersonation(
    tx: TenantTransaction,
    data: {
      adminId: string;
      storeId: string;
      reason: string;
      expiresAt: Date;
    },
  ): Promise<string> {
    const [row] = await tx
      .insert(platformImpersonations)
      .values(data)
      .returning({ id: platformImpersonations.id });
    return row!.id;
  }

  async endImpersonation(
    tx: TenantTransaction,
    id: string,
    adminId: string,
  ): Promise<string | undefined> {
    const [row] = await tx
      .update(platformImpersonations)
      .set({ endedAt: sql`now()` })
      .where(
        and(
          eq(platformImpersonations.id, id),
          eq(platformImpersonations.adminId, adminId),
          isNull(platformImpersonations.endedAt),
        ),
      )
      .returning({ storeId: platformImpersonations.storeId });
    return row?.storeId;
  }
}
