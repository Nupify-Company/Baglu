import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Page } from '../../../common/http/pagination.js';
import { slugify } from '../../../common/http/slugify.js';
import { TenantDatabase } from '../../tenancy/tenant-database.service.js';
import { AuditService } from '../../audit/audit.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import type { ListProductsQueryDto } from './dto/list-products.dto.js';
import type { CreateProductDto, UpdateProductDto } from './dto/product.dto.js';
import { VariantsRepository } from '../variants/repositories/variants.repository.js';
import {
  DuplicateProductSkuError,
  DuplicateProductSlugError,
  type Product,
  type ProductChanges,
  type ProductRow,
  ProductsRepository,
  UnknownCategoryError,
} from './repositories/products.repository.js';

export type { Product, ProductRow };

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
    private readonly products: ProductsRepository,
    private readonly variants: VariantsRepository,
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
        const created = await this.products.create(tx, tenant.storeId, {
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
        });
        // A product with no options has exactly one variant; it is created
        // here so the product can hold stock from the start.
        await this.variants.create(tx, tenant.storeId, {
          productId: created.id,
          combinationKey: '',
        });
        const categoryIds = await this.products.replaceCategories(
          tx,
          tenant.storeId,
          created.id,
          dto.categoryIds ?? [],
        );
        return { ...created, categoryIds };
      }),
    );
  }

  async get(tenant: TenantContext, id: string): Promise<Product> {
    const product = await this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.products.findWithCategories(tx, tenant.storeId, id),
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
        const current = await this.products.findById(tx, tenant.storeId, id, {
          lock: true,
        });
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

        const changes: ProductChanges = {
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
        const updated = await this.products.update(
          tx,
          tenant.storeId,
          id,
          changes,
        );
        const categoryIds =
          dto.categoryIds !== undefined
            ? await this.products.replaceCategories(
                tx,
                tenant.storeId,
                id,
                dto.categoryIds,
              )
            : await this.products.categoryIdsOf(tx, tenant.storeId, id);
        return { ...updated, categoryIds };
      }),
    );
  }

  list(
    tenant: TenantContext,
    query: ListProductsQueryDto,
  ): Promise<Page<Product>> {
    return this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.products.list(tx, tenant.storeId, {
        q: query.q,
        status: query.status,
        categoryId: query.categoryId,
        brand: query.brand,
        minPriceCents: query.minPriceCents,
        maxPriceCents: query.maxPriceCents,
        available: query.available,
        featured: query.featured,
        options: query.option,
        sort: query.sort,
        order: query.order,
        page: query.page,
        pageSize: query.pageSize,
      }),
    );
  }

  async changeStatus(
    tenant: TenantContext,
    id: string,
    status: 'DRAFT' | 'ACTIVE' | 'HIDDEN',
  ): Promise<Product> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const current = await this.products.findById(tx, tenant.storeId, id, {
        lock: true,
      });
      if (!current) throw new NotFoundException('Product not found');
      if (status === 'ACTIVE' && current.moderationHold) {
        throw new ConflictException(MODERATION_HOLD);
      }
      if (
        status === 'ACTIVE' &&
        !(await this.variants.hasActive(tx, tenant.storeId, id))
      ) {
        throw new ConflictException(NOTHING_TO_SELL);
      }
      await this.products.setStatus(tx, tenant.storeId, id, status);
      await this.audit.recordStoreUser(
        tx,
        tenant,
        'product.status',
        { type: 'product', id },
        { status },
      );
      return (await this.products.findWithCategories(tx, tenant.storeId, id))!;
    });
  }

  /**
   * Soft delete: the row, its variants and the stock history stay, but the
   * product disappears from every listing. Its slug and SKUs are released so
   * the store can reuse them.
   */
  async remove(tenant: TenantContext, id: string): Promise<void> {
    await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const current = await this.products.findById(tx, tenant.storeId, id, {
        lock: true,
      });
      if (!current) throw new NotFoundException('Product not found');
      await this.products.softDelete(tx, tenant.storeId, id);
      await this.audit.recordStoreUser(tx, tenant, 'product.delete', {
        type: 'product',
        id,
      });
    });
  }

  private async guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof DuplicateProductSkuError)
        throw new ConflictException(PRODUCT_SKU_TAKEN);
      if (error instanceof DuplicateProductSlugError)
        throw new ConflictException(PRODUCT_SLUG_TAKEN);
      if (error instanceof UnknownCategoryError)
        throw new BadRequestException(UNKNOWN_CATEGORY);
      throw error;
    }
  }
}
