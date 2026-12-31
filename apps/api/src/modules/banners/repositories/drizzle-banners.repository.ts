import { Injectable } from '@nestjs/common';
import { and, asc, eq, sql } from 'drizzle-orm';
import { storeBanners } from '../../../database/schema/index.js';
import type { TenantTransaction } from '../../tenancy/tenant-database.service.js';
import {
  type Banner,
  type BannerChanges,
  BannersRepository,
  type NewBanner,
} from './banners.repository.js';

const bannerOf = (storeId: string, id: string) =>
  and(eq(storeBanners.storeId, storeId), eq(storeBanners.id, id));

const toBanner = (row: typeof storeBanners.$inferSelect): Banner => ({
  id: row.id,
  title: row.title,
  imageUrl: row.imageUrl,
  targetUrl: row.targetUrl,
  position: row.position,
  isActive: row.isActive,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

@Injectable()
export class DrizzleBannersRepository extends BannersRepository {
  async list(tx: TenantTransaction, storeId: string): Promise<Banner[]> {
    const rows = await tx
      .select()
      .from(storeBanners)
      .where(eq(storeBanners.storeId, storeId))
      .orderBy(asc(storeBanners.position), asc(storeBanners.id));
    return rows.map(toBanner);
  }

  async find(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<Banner | undefined> {
    const [row] = await tx
      .select()
      .from(storeBanners)
      .where(bannerOf(storeId, id))
      .limit(1);
    return row && toBanner(row);
  }

  async create(
    tx: TenantTransaction,
    storeId: string,
    data: NewBanner,
  ): Promise<Banner> {
    const [row] = await tx
      .insert(storeBanners)
      .values({ storeId, ...data })
      .returning();
    return toBanner(row!);
  }

  async update(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    changes: BannerChanges,
  ): Promise<Banner | undefined> {
    const [row] = await tx
      .update(storeBanners)
      .set({ ...changes, updatedAt: sql`now()` })
      .where(bannerOf(storeId, id))
      .returning();
    return row && toBanner(row);
  }

  async delete(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void> {
    await tx.delete(storeBanners).where(bannerOf(storeId, id));
  }
}
