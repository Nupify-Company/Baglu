import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { isUniqueViolation } from '../../../common/http/db-errors.js';
import {
  inventoryMovements,
  orderItems,
  productOptionGroups,
  productOptionValues,
  productVariants,
  variantOptions,
} from '../../../database/schema/index.js';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { lockProduct } from '../product-lookup.js';
import { StockService } from '../stock/stock.service.js';
import type { CreateVariantDto, UpdateVariantDto } from './dto/variant.dto.js';

export interface VariantOption {
  groupId: string;
  groupName: string;
  valueId: string;
  value: string;
}
export interface Variant {
  id: string;
  productId: string;
  sku: string | null;
  stockQuantity: number;
  priceOverrideCents: number | null;
  isActive: boolean;
  options: VariantOption[];
}

export const SKU_TAKEN = 'Variant SKU is already in use';
export const COMBINATION_TAKEN = 'A variant with these options already exists';
export const VARIANT_HAS_HISTORY =
  'This variant has stock history; deactivate it instead of deleting';

@Injectable()
export class VariantsService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly stock: StockService,
  ) {}

  list(tenant: TenantContext, productId: string): Promise<Variant[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(tx, tenant.storeId, productId);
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
        await lockProduct(tx, tenant.storeId, productId);
        const combinationKey = await this.resolveCombination(
          tx,
          tenant.storeId,
          productId,
          dto.optionValueIds,
        );
        const [created] = await tx
          .insert(productVariants)
          .values({
            storeId: tenant.storeId,
            productId,
            sku: dto.sku,
            combinationKey,
            priceOverrideCents: dto.priceOverrideCents,
            isActive: dto.isActive,
          })
          .returning({ id: productVariants.id });
        const groupValues = await this.groupOfEachValue(
          tx,
          tenant.storeId,
          dto.optionValueIds,
        );
        if (groupValues.length > 0) {
          await tx.insert(variantOptions).values(
            groupValues.map(({ groupId, valueId }) => ({
              storeId: tenant.storeId,
              variantId: created!.id,
              groupId,
              optionValueId: valueId,
            })),
          );
        }
        if (dto.initialStock) {
          await this.stock.apply(tx, tenant, {
            variantId: created!.id,
            type: 'IN',
            quantity: dto.initialStock,
            reason: 'Opening stock',
          });
        }
        const variants = await this.load(tx, tenant.storeId, productId);
        return variants.find((v) => v.id === created!.id)!;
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
        await lockProduct(tx, tenant.storeId, productId);
        const changes = {
          ...(dto.sku !== undefined && { sku: dto.sku }),
          ...(dto.priceOverrideCents !== undefined && {
            priceOverrideCents: dto.priceOverrideCents,
          }),
          ...(dto.isActive !== undefined && { isActive: dto.isActive }),
        };
        if (Object.keys(changes).length > 0) {
          const updated = await tx
            .update(productVariants)
            .set({ ...changes, updatedAt: sql`now()` })
            .where(this.variantWhere(tenant.storeId, productId, variantId))
            .returning({ id: productVariants.id });
          if (updated.length === 0)
            throw new NotFoundException('Variant not found');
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
      await lockProduct(tx, tenant.storeId, productId);
      const [variant] = await tx
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(this.variantWhere(tenant.storeId, productId, variantId))
        .for('update')
        .limit(1);
      if (!variant) throw new NotFoundException('Variant not found');
      const [history] = await tx
        .select({ id: inventoryMovements.id })
        .from(inventoryMovements)
        .where(
          and(
            eq(inventoryMovements.storeId, tenant.storeId),
            eq(inventoryMovements.variantId, variantId),
          ),
        )
        .limit(1);
      const [ordered] = await tx
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(
          and(
            eq(orderItems.storeId, tenant.storeId),
            eq(orderItems.variantId, variantId),
          ),
        )
        .limit(1);
      if (history || ordered) throw new ConflictException(VARIANT_HAS_HISTORY);
      await tx
        .delete(productVariants)
        .where(this.variantWhere(tenant.storeId, productId, variantId));
    });
  }

  /** The options of every variant of a product, ordered for display. */
  async load(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<Variant[]> {
    const rows = await tx
      .select()
      .from(productVariants)
      .where(
        and(
          eq(productVariants.storeId, storeId),
          eq(productVariants.productId, productId),
        ),
      )
      .orderBy(asc(productVariants.createdAt), asc(productVariants.id));
    if (rows.length === 0) return [];
    const options = await tx
      .select({
        variantId: variantOptions.variantId,
        groupId: productOptionGroups.id,
        groupName: productOptionGroups.name,
        groupPosition: productOptionGroups.position,
        valueId: productOptionValues.id,
        value: productOptionValues.value,
      })
      .from(variantOptions)
      .innerJoin(
        productOptionValues,
        and(
          eq(productOptionValues.storeId, variantOptions.storeId),
          eq(productOptionValues.id, variantOptions.optionValueId),
        ),
      )
      .innerJoin(
        productOptionGroups,
        and(
          eq(productOptionGroups.storeId, variantOptions.storeId),
          eq(productOptionGroups.id, variantOptions.groupId),
        ),
      )
      .where(
        and(
          eq(variantOptions.storeId, storeId),
          inArray(
            variantOptions.variantId,
            rows.map((row) => row.id),
          ),
        ),
      )
      .orderBy(
        asc(productOptionGroups.position),
        asc(productOptionGroups.name),
      );
    return rows.map((row) => ({
      id: row.id,
      productId: row.productId,
      sku: row.sku,
      stockQuantity: row.stockQuantity,
      priceOverrideCents: row.priceOverrideCents,
      isActive: row.isActive,
      options: options
        .filter((option) => option.variantId === row.id)
        .map(({ groupId, groupName, valueId, value }) => ({
          groupId,
          groupName,
          valueId,
          value,
        })),
    }));
  }

  private variantWhere(storeId: string, productId: string, variantId: string) {
    return and(
      eq(productVariants.storeId, storeId),
      eq(productVariants.productId, productId),
      eq(productVariants.id, variantId),
    );
  }

  private async groupOfEachValue(
    tx: TenantTransaction,
    storeId: string,
    valueIds: string[],
  ): Promise<{ groupId: string; valueId: string }[]> {
    if (valueIds.length === 0) return [];
    const rows = await tx
      .select({
        groupId: productOptionValues.groupId,
        valueId: productOptionValues.id,
      })
      .from(productOptionValues)
      .where(
        and(
          eq(productOptionValues.storeId, storeId),
          inArray(productOptionValues.id, valueIds),
        ),
      );
    return rows;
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
    const groups = await tx
      .select({ id: productOptionGroups.id })
      .from(productOptionGroups)
      .where(
        and(
          eq(productOptionGroups.storeId, storeId),
          eq(productOptionGroups.productId, productId),
        ),
      );
    const picked = await this.groupOfEachValue(tx, storeId, unique);
    if (picked.length !== unique.length) {
      throw new BadRequestException('Unknown option value');
    }
    const groupIds = new Set(groups.map((g) => g.id));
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
      if (isUniqueViolation(error)) {
        const constraint =
          (error as { cause?: { constraint?: string } }).cause?.constraint ??
          '';
        throw new ConflictException(
          constraint.includes('sku') ? SKU_TAKEN : COMBINATION_TAKEN,
        );
      }
      throw error;
    }
  }
}
