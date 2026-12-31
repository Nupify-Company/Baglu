import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { OptionsRepository } from '../options/repositories/options.repository.js';
import { lockProduct } from '../product-lookup.js';
import { ProductsRepository } from '../products/repositories/products.repository.js';
import { StockService } from '../stock/stock.service.js';
import type { CreateVariantDto, UpdateVariantDto } from './dto/variant.dto.js';
import {
  DuplicateCombinationError,
  DuplicateSkuError,
  type Variant,
  type VariantOption,
  VariantsRepository,
} from './repositories/variants.repository.js';

export type { Variant, VariantOption };

export const SKU_TAKEN = 'Variant SKU is already in use';
export const COMBINATION_TAKEN = 'A variant with these options already exists';
export const VARIANT_HAS_HISTORY =
  'This variant has stock history; deactivate it instead of deleting';

@Injectable()
export class VariantsService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly variants: VariantsRepository,
    private readonly options: OptionsRepository,
    private readonly products: ProductsRepository,
    private readonly stock: StockService,
  ) {}

  list(tenant: TenantContext, productId: string): Promise<Variant[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(this.products, tx, tenant.storeId, productId);
      return this.load(tx, tenant.storeId, productId);
    });
  }

  async create(
    tenant: TenantContext,
    productId: string,
    dto: CreateVariantDto,
  ): Promise<Variant> {
    return this.guarded(() =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(this.products, tx, tenant.storeId, productId);
        const combinationKey = await this.resolveCombination(
          tx,
          tenant.storeId,
          productId,
          dto.optionValueIds,
        );
        const variantId = await this.variants.create(tx, tenant.storeId, {
          productId,
          sku: dto.sku,
          combinationKey,
          priceOverrideCents: dto.priceOverrideCents,
          isActive: dto.isActive,
        });
        const picks = await this.variants.groupOfEachValue(
          tx,
          tenant.storeId,
          dto.optionValueIds,
        );
        await this.variants.addOptions(tx, tenant.storeId, variantId, picks);
        if (dto.initialStock) {
          await this.stock.apply(tx, tenant, {
            variantId,
            type: 'IN',
            quantity: dto.initialStock,
            reason: 'Opening stock',
          });
        }
        const variants = await this.load(tx, tenant.storeId, productId);
        return variants.find((v) => v.id === variantId)!;
      }),
    );
  }

  async update(
    tenant: TenantContext,
    productId: string,
    variantId: string,
    dto: UpdateVariantDto,
  ): Promise<Variant> {
    return this.guarded(() =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(this.products, tx, tenant.storeId, productId);
        const changes = {
          ...(dto.sku !== undefined && { sku: dto.sku }),
          ...(dto.priceOverrideCents !== undefined && {
            priceOverrideCents: dto.priceOverrideCents,
          }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        };
        if (Object.keys(changes).length > 0) {
          const found = await this.variants.update(
            tx,
            tenant.storeId,
            productId,
            variantId,
            changes,
          );
          if (!found) throw new NotFoundException('Variant not found');
        }
        const variants = await this.load(tx, tenant.storeId, productId);
        const variant = variants.find((v) => v.id === variantId);
        if (!variant) throw new NotFoundException('Variant not found');
        return variant;
      }),
    );
  }

  async remove(
    tenant: TenantContext,
    productId: string,
    variantId: string,
  ): Promise<void> {
    await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(this.products, tx, tenant.storeId, productId);
      const found = await this.variants.lock(
        tx,
        tenant.storeId,
        productId,
        variantId,
      );
      if (!found) throw new NotFoundException('Variant not found');
      const history =
        (await this.variants.hasStockMovements(
          tx,
          tenant.storeId,
          variantId,
        )) || (await this.variants.hasOrders(tx, tenant.storeId, variantId));
      if (history) throw new ConflictException(VARIANT_HAS_HISTORY);
      await this.variants.delete(tx, tenant.storeId, productId, variantId);
    });
  }

  /** The options of every variant of a product, ordered for display. */
  load(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<Variant[]> {
    return this.variants.list(tx, storeId, productId);
  }

  /**
   * A variant must pick exactly one value from each option group of its
   * product, and nothing else. Returns the key that makes the combination
   * unique within the product.
   */
  private async resolveCombination(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    valueIds: string[],
  ): Promise<string> {
    const unique = [...new Set(valueIds)];
    if (unique.length !== valueIds.length) {
      throw new BadRequestException('optionValueIds contains repeated values');
    }
    const groups = await this.options.groupIds(tx, storeId, productId);
    const picked = await this.variants.groupOfEachValue(tx, storeId, unique);
    if (picked.length !== unique.length) {
      throw new BadRequestException('Unknown option value');
    }
    const groupIds = new Set(groups);
    const pickedGroups = new Set(picked.map((p) => p.groupId));
    if (
      pickedGroups.size !== picked.length ||
      picked.some((p) => !groupIds.has(p.groupId)) ||
      pickedGroups.size !== groupIds.size
    ) {
      throw new BadRequestException(
        'Pick exactly one value for each option of the product',
      );
    }
    return [...unique].sort((a, b) => a.localeCompare(b)).join(',');
  }

  private async guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof DuplicateSkuError)
        throw new ConflictException(SKU_TAKEN);
      if (error instanceof DuplicateCombinationError)
        throw new ConflictException(COMBINATION_TAKEN);
      throw error;
    }
  }
}
