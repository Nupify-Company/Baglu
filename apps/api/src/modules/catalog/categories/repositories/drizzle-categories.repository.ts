import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, sql, type SQL } from 'drizzle-orm';
import { isUniqueViolation } from '../../../../common/http/db-errors.js';
import { pageOffset, type Page } from '../../../../common/http/pagination.js';
import {
  categories,
  productCategories,
} from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import {
  CategoriesRepository,
  type Category,
  type CategoryChanges,
  type CategoryFilter,
  DuplicateCategorySlugError,
  type NewCategory,
} from './categories.repository.js';

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

const inStore = (storeId: string, id: string) =>
  and(eq(categories.storeId, storeId), eq(categories.id, id));

@Injectable()
export class DrizzleCategoriesRepository extends CategoriesRepository {
  async list(
    tx: TenantTransaction,
    storeId: string,
    filter: CategoryFilter,
  ): Promise<Page<Category>> {
    const filters: SQL[] = [eq(categories.storeId, storeId)];
    if (filter.q) {
      filters.push(ilike(categories.name, `%${escapeLike(filter.q)}%`));
    }
    if (filter.isActive !== undefined) {
      filters.push(eq(categories.isActive, filter.isActive));
    }
    const where = and(...filters);
    const column = {
      position: categories.position,
      name: categories.name,
      createdAt: categories.createdAt,
    }[filter.sort];
    const direction = filter.order === 'desc' ? desc : asc;
    const [{ total }] = await tx
      .select({ total: count() })
      .from(categories)
      .where(where);
    const items = await tx
      .select()
      .from(categories)
      .where(where)
      .orderBy(direction(column), asc(categories.id))
      .limit(filter.pageSize)
      .offset(pageOffset(filter));
    return { items, page: filter.page, pageSize: filter.pageSize, total };
  }

  async findById(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    options: { lock?: boolean } = {},
  ): Promise<Category | undefined> {
    const query = tx
      .select()
      .from(categories)
      .where(inStore(storeId, id))
      .limit(1);
    const [row] = await (options.lock ? query.for('update') : query);
    return row;
  }

  async create(
    tx: TenantTransaction,
    storeId: string,
    data: NewCategory,
  ): Promise<Category> {
    try {
      const [row] = await tx
        .insert(categories)
        .values({ storeId, ...data })
        .returning();
      return row!;
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateCategorySlugError();
      throw error;
    }
  }

  async createMany(
    tx: TenantTransaction,
    storeId: string,
    data: NewCategory[],
  ): Promise<void> {
    await tx
      .insert(categories)
      .values(data.map((row) => ({ storeId, ...row })));
  }

  async update(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    changes: CategoryChanges,
  ): Promise<Category | undefined> {
    try {
      const [row] = await tx
        .update(categories)
        .set({ ...changes, updatedAt: sql`now()` })
        .where(inStore(storeId, id))
        .returning();
      return row;
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateCategorySlugError();
      throw error;
    }
  }

  async countProducts(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<number> {
    const [linked] = await tx
      .select({ n: count() })
      .from(productCategories)
      .where(
        and(
          eq(productCategories.storeId, storeId),
          eq(productCategories.categoryId, id),
        ),
      );
    return linked!.n;
  }

  async delete(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void> {
    await tx.delete(categories).where(inStore(storeId, id));
  }
}
