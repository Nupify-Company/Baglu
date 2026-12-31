import { Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../../../../common/http/db-errors.js';
import { pageOffset, type Page } from '../../../../common/http/pagination.js';
import {
  categories,
  productCategories,
  productVariants,
  products,
} from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import { allOf, productFilters } from './product-filters.js';
import {
  DuplicateProductSkuError,
  DuplicateProductSlugError,
  type NewProduct,
  type Product,
  type ProductChanges,
  type ProductQuery,
  ProductsRepository,
  type ProductRow,
  type ProductStatus,
  UnknownCategoryError,
} from './products.repository.js';

const visible = (storeId: string, id: string) =>
  and(
    eq(products.storeId, storeId),
    eq(products.id, id),
    isNull(products.deletedAt),
  )!;

function asDuplicate(error: unknown): unknown {
  if (!isUniqueViolation(error)) return error;
  const detail = JSON.stringify(
    (error as { cause?: { constraint?: string } }).cause?.constraint ??
      (error as { constraint?: string }).constraint ??
      '',
  );
  return detail.includes('sku')
    ? new DuplicateProductSkuError()
    : new DuplicateProductSlugError();
}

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
      .where(visible(storeId, productId))
      .for('update')
      .limit(1);
    return product !== undefined;
  }

  async create(
    tx: TenantTransaction,
    storeId: string,
    data: NewProduct,
  ): Promise<ProductRow> {
    try {
      const [row] = await tx
        .insert(products)
        .values({ storeId, ...data })
        .returning();
      return row!;
    } catch (error) {
      throw asDuplicate(error);
    }
  }

  async findById(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    options: { lock?: boolean } = {},
  ): Promise<ProductRow | undefined> {
    const query = tx
      .select()
      .from(products)
      .where(visible(storeId, id))
      .limit(1);
    const [row] = await (options.lock ? query.for('update') : query);
    return row;
  }

  async findWithCategories(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<Product | undefined> {
    const row = await this.findById(tx, storeId, id);
    if (!row) return undefined;
    return { ...row, categoryIds: await this.categoryIdsOf(tx, storeId, id) };
  }

  async update(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    changes: ProductChanges,
  ): Promise<ProductRow> {
    try {
      const [row] = await tx
        .update(products)
        .set({ ...changes, updatedAt: sql`now()` })
        .where(visible(storeId, id))
        .returning();
      return row!;
    } catch (error) {
      throw asDuplicate(error);
    }
  }

  async list(
    tx: TenantTransaction,
    storeId: string,
    query: ProductQuery,
  ): Promise<Page<Product>> {
    const where = allOf(productFilters(storeId, query));
    const column = {
      createdAt: products.createdAt,
      name: products.name,
      price: products.priceCents,
    }[query.sort];
    const direction = query.order === 'asc' ? asc : desc;
    const [{ total }] = await tx
      .select({ total: count() })
      .from(products)
      .where(where);
    const rows = await tx
      .select()
      .from(products)
      .where(where)
      .orderBy(direction(column), asc(products.id))
      .limit(query.pageSize)
      .offset(pageOffset(query));
    const items = await this.withCategories(tx, storeId, rows);
    return { items, page: query.page, pageSize: query.pageSize, total };
  }

  async setStatus(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    status: ProductStatus,
  ): Promise<void> {
    await tx
      .update(products)
      .set({ status, updatedAt: sql`now()` })
      .where(visible(storeId, id));
  }

  async softDelete(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void> {
    const tag = id.slice(0, 8);
    await tx
      .update(productVariants)
      .set({
        isActive: false,
        sku: sql`CASE WHEN ${productVariants.sku} IS NULL THEN NULL ELSE left(${productVariants.sku}, 80) || '~del~' || ${tag}::text END`,
      })
      .where(
        and(
          eq(productVariants.storeId, storeId),
          eq(productVariants.productId, id),
        ),
      );
    await tx
      .update(products)
      .set({
        deletedAt: sql`now()`,
        status: 'HIDDEN',
        slug: sql`left(${products.slug}, 150) || '-deleted-' || ${tag}::text`,
        sku: sql`CASE WHEN ${products.sku} IS NULL THEN NULL ELSE left(${products.sku}, 80) || '~del~' || ${tag}::text END`,
        updatedAt: sql`now()`,
      })
      .where(visible(storeId, id));
  }

  async categoryIdsOf(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<string[]> {
    const rows = await tx
      .select({ id: productCategories.categoryId })
      .from(productCategories)
      .where(
        and(
          eq(productCategories.storeId, storeId),
          eq(productCategories.productId, productId),
        ),
      )
      .orderBy(asc(productCategories.categoryId));
    return rows.map((row) => row.id);
  }

  async replaceCategories(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    categoryIds: string[],
  ): Promise<string[]> {
    const unique = [...new Set(categoryIds)];
    if (unique.length > 0) {
      const found = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(eq(categories.storeId, storeId), inArray(categories.id, unique)),
        );
      if (found.length !== unique.length) throw new UnknownCategoryError();
    }
    await tx
      .delete(productCategories)
      .where(
        and(
          eq(productCategories.storeId, storeId),
          eq(productCategories.productId, productId),
        ),
      );
    if (unique.length > 0) {
      try {
        await tx
          .insert(productCategories)
          .values(
            unique.map((categoryId) => ({ storeId, productId, categoryId })),
          );
      } catch (error) {
        if (isForeignKeyViolation(error)) throw new UnknownCategoryError();
        throw error;
      }
    }
    return unique.sort((a, b) => a.localeCompare(b));
  }

  private async withCategories(
    tx: TenantTransaction,
    storeId: string,
    rows: ProductRow[],
  ): Promise<Product[]> {
    if (rows.length === 0) return [];
    const links = await tx
      .select({
        productId: productCategories.productId,
        categoryId: productCategories.categoryId,
      })
      .from(productCategories)
      .where(
        and(
          eq(productCategories.storeId, storeId),
          inArray(
            productCategories.productId,
            rows.map((row) => row.id),
          ),
        ),
      );
    return rows.map((row) => ({
      ...row,
      categoryIds: links
        .filter((link) => link.productId === row.id)
        .map((link) => link.categoryId)
        .sort((a, b) => a.localeCompare(b)),
    }));
  }
}
