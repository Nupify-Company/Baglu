import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNull,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../../../common/http/db-errors.js';
import { type Page, pageOffset } from '../../../common/http/pagination.js';
import { slugify } from '../../../common/http/slugify.js';
import {
  categories,
  productCategories,
  productVariants,
  products,
} from '../../../database/schema/index.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../tenancy/tenant-database.service.js';
import { AuditService } from '../../audit/audit.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import type { ListProductsQueryDto } from './dto/list-products.dto.js';
import type { CreateProductDto, UpdateProductDto } from './dto/product.dto.js';
import { allOf, productFilters } from './product-filters.js';

export type ProductRow = typeof products.$inferSelect;
export type Product = ProductRow & { categoryIds: string[] };

export const PRODUCT_SLUG_TAKEN = 'Product slug is already in use';
export const PRODUCT_SKU_TAKEN = 'Product SKU is already in use';
export const MODERATION_HOLD =
  'This product was taken down by the platform and cannot be published';
export const NOTHING_TO_SELL =
  'Add at least one active variant before publishing';
export const UNKNOWN_CATEGORY = 'One or more categories do not exist';

const ATTRIBUTE_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_ATTRIBUTES = 50;
const MAX_ATTRIBUTE_TEXT = 1000;

type Attributes = Record<string, string | number | boolean>;

/** Free fields must be flat, with short keys and plain values. */
function validateAttributes(input: Record<string, unknown>): Attributes {
  const entries = Object.entries(input);
  if (entries.length > MAX_ATTRIBUTES) {
    throw new BadRequestException(`At most ${MAX_ATTRIBUTES} attributes`);
  }
  const clean: Attributes = {};
  for (const [key, value] of entries) {
    if (!ATTRIBUTE_KEY.test(key)) {
      throw new BadRequestException(
        `Invalid attribute key "${key.slice(0, 40)}"`,
      );
    }
    const ok =
      (typeof value === 'string' && value.length <= MAX_ATTRIBUTE_TEXT) ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      typeof value === 'boolean';
    if (!ok) {
      throw new BadRequestException(`Invalid value for attribute "${key}"`);
    }
    clean[key] = value as string | number | boolean;
  }
  return clean;
}

interface PriceState {
  priceCents: number | null;
  priceOnRequest: boolean;
  compareAtPriceCents: number | null;
}

/** Mirrors the products_price_check constraint with a readable error. */
function assertPrice(price: PriceState): void {
  if (price.priceOnRequest) {
    if (price.priceCents !== null || price.compareAtPriceCents !== null) {
      throw new BadRequestException(
        'A product sold on request cannot have a price',
      );
    }
    return;
  }
  if (price.priceCents === null) {
    throw new BadRequestException(
      'priceCents is required unless priceOnRequest is true',
    );
  }
  if (
    price.compareAtPriceCents !== null &&
    price.compareAtPriceCents < price.priceCents
  ) {
    throw new BadRequestException(
      'compareAtPriceCents cannot be lower than priceCents',
    );
  }
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly audit: AuditService,
  ) {}

  async create(tenant: TenantContext, dto: CreateProductDto): Promise<Product> {
    const slug = dto.slug ?? slugify(dto.name);
    if (!slug) throw new BadRequestException('Could not derive a slug');
    const price: PriceState = {
      priceCents: dto.priceCents ?? null,
      priceOnRequest: dto.priceOnRequest ?? false,
      compareAtPriceCents: dto.compareAtPriceCents ?? null,
    };
    assertPrice(price);
    const attributes = validateAttributes(dto.attributes ?? {});

    return this.guarded(() =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        const [created] = await tx
          .insert(products)
          .values({
            storeId: tenant.storeId,
            name: dto.name.trim(),
            slug,
            description: dto.description,
            brand: dto.brand,
            sku: dto.sku,
            condition: dto.condition,
            warranty: dto.warranty,
            ...price,
            attributes,
            isFeatured: dto.isFeatured,
          })
          .returning();
        // A product with no options has exactly one variant; it is created
        // here so the product can hold stock from the start.
        await tx.insert(productVariants).values({
          storeId: tenant.storeId,
          productId: created!.id,
        });
        const categoryIds = await this.setCategories(
          tx,
          tenant.storeId,
          created!.id,
          dto.categoryIds ?? [],
        );
        return { ...created!, categoryIds };
      }),
    );
  }

  async get(tenant: TenantContext, id: string): Promise<Product> {
    const product = await this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.load(tx, tenant.storeId, id),
    );
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async update(
    tenant: TenantContext,
    id: string,
    dto: UpdateProductDto,
  ): Promise<Product> {
    return this.guarded(() =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        const [current] = await tx
          .select()
          .from(products)
          .where(this.visible(tenant.storeId, id))
          .for('update')
          .limit(1);
        if (!current) throw new NotFoundException('Product not found');

        // Judge the price rules on the product as it will be, not on the patch.
        const price: PriceState = {
          priceCents:
            dto.priceCents !== undefined
              ? dto.priceCents
              : dto.priceOnRequest
                ? null
                : current.priceCents,
          priceOnRequest: dto.priceOnRequest ?? current.priceOnRequest,
          compareAtPriceCents:
            dto.compareAtPriceCents !== undefined
              ? dto.compareAtPriceCents
              : dto.priceOnRequest
                ? null
                : current.compareAtPriceCents,
        };
        assertPrice(price);

        const changes = {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.slug !== undefined && { slug: dto.slug }),
          ...(dto.description !== undefined && {
            description: dto.description,
          }),
          ...(dto.brand !== undefined && { brand: dto.brand }),
          ...(dto.sku !== undefined && { sku: dto.sku }),
          ...(dto.condition !== undefined && { condition: dto.condition }),
          ...(dto.warranty !== undefined && { warranty: dto.warranty }),
          ...(dto.attributes !== undefined && {
            attributes: validateAttributes(dto.attributes),
          }),
          ...(dto.isFeatured !== undefined && { isFeatured: dto.isFeatured }),
          ...price,
        };
        const [updated] = await tx
          .update(products)
          .set({ ...changes, updatedAt: sql`now()` })
          .where(this.visible(tenant.storeId, id))
          .returning();
        const categoryIds =
          dto.categoryIds !== undefined
            ? await this.setCategories(tx, tenant.storeId, id, dto.categoryIds)
            : await this.categoryIdsOf(tx, tenant.storeId, id);
        return { ...updated!, categoryIds };
      }),
    );
  }

  list(
    tenant: TenantContext,
    query: ListProductsQueryDto,
  ): Promise<Page<Product>> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const where = allOf(
        productFilters(tenant.storeId, {
          q: query.q,
          status: query.status,
          categoryId: query.categoryId,
          brand: query.brand,
          minPriceCents: query.minPriceCents,
          maxPriceCents: query.maxPriceCents,
          available: query.available,
          featured: query.featured,
          options: query.option,
        }),
      );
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
      const items = await this.withCategories(tx, tenant.storeId, rows);
      return { items, page: query.page, pageSize: query.pageSize, total };
    });
  }

  async changeStatus(
    tenant: TenantContext,
    id: string,
    status: 'DRAFT' | 'ACTIVE' | 'HIDDEN',
  ): Promise<Product> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const [current] = await tx
        .select({ id: products.id, hold: products.moderationHold })
        .from(products)
        .where(this.visible(tenant.storeId, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Product not found');
      if (status === 'ACTIVE' && current.hold) {
        throw new ConflictException(MODERATION_HOLD);
      }
      if (status === 'ACTIVE') {
        const [variant] = await tx
          .select({ id: productVariants.id })
          .from(productVariants)
          .where(
            and(
              eq(productVariants.storeId, tenant.storeId),
              eq(productVariants.productId, id),
              eq(productVariants.isActive, true),
            ),
          )
          .limit(1);
        if (!variant) throw new ConflictException(NOTHING_TO_SELL);
      }
      await tx
        .update(products)
        .set({ status, updatedAt: sql`now()` })
        .where(this.visible(tenant.storeId, id));
      await this.audit.recordStoreUser(
        tx,
        tenant,
        'product.status',
        { type: 'product', id },
        { status },
      );
      return (await this.load(tx, tenant.storeId, id))!;
    });
  }

  /**
   * Soft delete: the row, its variants and the stock history stay, but the
   * product disappears from every listing. Its slug and SKUs are released so
   * the store can reuse them.
   */
  async remove(tenant: TenantContext, id: string): Promise<void> {
    await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const [current] = await tx
        .select({ id: products.id })
        .from(products)
        .where(this.visible(tenant.storeId, id))
        .for('update')
        .limit(1);
      if (!current) throw new NotFoundException('Product not found');
      const tag = id.slice(0, 8);
      await tx
        .update(productVariants)
        .set({
          isActive: false,
          sku: sql`CASE WHEN ${productVariants.sku} IS NULL THEN NULL ELSE left(${productVariants.sku}, 80) || '~del~' || ${tag}::text END`,
        })
        .where(
          and(
            eq(productVariants.storeId, tenant.storeId),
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
        .where(this.visible(tenant.storeId, id));
      await this.audit.recordStoreUser(tx, tenant, 'product.delete', {
        type: 'product',
        id,
      });
    });
  }

  /** Not deleted, in this store. Deleted products behave as if they never existed. */
  private visible(storeId: string, id: string): SQL {
    return and(
      eq(products.storeId, storeId),
      eq(products.id, id),
      isNull(products.deletedAt),
    )!;
  }

  private async load(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<Product | undefined> {
    const [row] = await tx
      .select()
      .from(products)
      .where(this.visible(storeId, id))
      .limit(1);
    if (!row) return undefined;
    return {
      ...row,
      categoryIds: await this.categoryIdsOf(tx, storeId, id),
    };
  }

  private async categoryIdsOf(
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

  /** Replaces the product's categories. Unknown or foreign ids are rejected. */
  private async setCategories(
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
      if (found.length !== unique.length) {
        throw new BadRequestException(UNKNOWN_CATEGORY);
      }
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
      await tx
        .insert(productCategories)
        .values(
          unique.map((categoryId) => ({ storeId, productId, categoryId })),
        );
    }
    return unique.sort((a, b) => a.localeCompare(b));
  }

  private async guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error)) {
        const detail = JSON.stringify(
          (error as { cause?: { constraint?: string } }).cause?.constraint ??
            (error as { constraint?: string }).constraint ??
            '',
        );
        throw new ConflictException(
          detail.includes('sku') ? PRODUCT_SKU_TAKEN : PRODUCT_SLUG_TAKEN,
        );
      }
      if (isForeignKeyViolation(error)) {
        throw new BadRequestException(UNKNOWN_CATEGORY);
      }
      throw error;
    }
  }
}
