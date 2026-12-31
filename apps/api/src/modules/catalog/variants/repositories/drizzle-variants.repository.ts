import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { isUniqueViolation } from '../../../../common/http/db-errors.js';
import {
  inventoryMovements,
  orderItems,
  productOptionGroups,
  productOptionValues,
  productVariants,
  variantOptions,
} from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import {
  DuplicateCombinationError,
  DuplicateSkuError,
  type NewVariant,
  type Variant,
  type VariantChanges,
  VariantsRepository,
} from './variants.repository.js';

const variantOf = (storeId: string, productId: string, variantId: string) =>
  and(
    eq(productVariants.storeId, storeId),
    eq(productVariants.productId, productId),
    eq(productVariants.id, variantId),
  );

function constraintOf(error: unknown): string {
  return (error as { cause?: { constraint?: string } }).cause?.constraint ?? '';
}

function asDuplicate(error: unknown): unknown {
  if (!isUniqueViolation(error)) return error;
  return constraintOf(error).includes('sku')
    ? new DuplicateSkuError()
    : new DuplicateCombinationError();
}

@Injectable()
export class DrizzleVariantsRepository extends VariantsRepository {
  async list(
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

  async create(
    tx: TenantTransaction,
    storeId: string,
    data: NewVariant,
  ): Promise<string> {
    try {
      const [created] = await tx
        .insert(productVariants)
        .values({ storeId, ...data })
        .returning({ id: productVariants.id });
      return created!.id;
    } catch (error) {
      throw asDuplicate(error);
    }
  }

  async addOptions(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
    picks: { groupId: string; valueId: string }[],
  ): Promise<void> {
    if (picks.length === 0) return;
    await tx.insert(variantOptions).values(
      picks.map(({ groupId, valueId }) => ({
        storeId,
        variantId,
        groupId,
        optionValueId: valueId,
      })),
    );
  }

  async groupOfEachValue(
    tx: TenantTransaction,
    storeId: string,
    valueIds: string[],
  ): Promise<{ groupId: string; valueId: string }[]> {
    if (valueIds.length === 0) return [];
    return tx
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
  }

  async update(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    variantId: string,
    changes: VariantChanges,
  ): Promise<boolean> {
    try {
      const updated = await tx
        .update(productVariants)
        .set({ ...changes, updatedAt: sql`now()` })
        .where(variantOf(storeId, productId, variantId))
        .returning({ id: productVariants.id });
      return updated.length > 0;
    } catch (error) {
      throw asDuplicate(error);
    }
  }

  async lock(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    variantId: string,
  ): Promise<boolean> {
    const [variant] = await tx
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(variantOf(storeId, productId, variantId))
      .for('update')
      .limit(1);
    return variant !== undefined;
  }

  async hasActive(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<boolean> {
    const [variant] = await tx
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.storeId, storeId),
          eq(productVariants.productId, productId),
          eq(productVariants.isActive, true),
        ),
      )
      .limit(1);
    return variant !== undefined;
  }

  async hasStockMovements(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
  ): Promise<boolean> {
    const [row] = await tx
      .select({ id: inventoryMovements.id })
      .from(inventoryMovements)
      .where(
        and(
          eq(inventoryMovements.storeId, storeId),
          eq(inventoryMovements.variantId, variantId),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  async hasOrders(
    tx: TenantTransaction,
    storeId: string,
    variantId: string,
  ): Promise<boolean> {
    const [row] = await tx
      .select({ id: orderItems.id })
      .from(orderItems)
      .where(
        and(
          eq(orderItems.storeId, storeId),
          eq(orderItems.variantId, variantId),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  async delete(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    variantId: string,
  ): Promise<void> {
    await tx
      .delete(productVariants)
      .where(variantOf(storeId, productId, variantId));
  }
}
