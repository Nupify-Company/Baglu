import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { isUniqueViolation } from '../../../../common/http/db-errors.js';
import {
  productOptionGroups,
  productOptionValues,
  productVariants,
  variantOptions,
} from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';
import {
  DuplicateOptionGroupNameError,
  DuplicateOptionValueError,
  type NewOptionGroup,
  type OptionGroup,
  OptionsRepository,
} from './options.repository.js';

const groupOf = (storeId: string, productId: string, groupId: string) =>
  and(
    eq(productOptionGroups.storeId, storeId),
    eq(productOptionGroups.productId, productId),
    eq(productOptionGroups.id, groupId),
  );

@Injectable()
export class DrizzleOptionsRepository extends OptionsRepository {
  async listGroups(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<OptionGroup[]> {
    const groups = await tx
      .select()
      .from(productOptionGroups)
      .where(
        and(
          eq(productOptionGroups.storeId, storeId),
          eq(productOptionGroups.productId, productId),
        ),
      )
      .orderBy(
        asc(productOptionGroups.position),
        asc(productOptionGroups.name),
      );
    if (groups.length === 0) return [];
    const values = await tx
      .select()
      .from(productOptionValues)
      .where(
        and(
          eq(productOptionValues.storeId, storeId),
          inArray(
            productOptionValues.groupId,
            groups.map((g) => g.id),
          ),
        ),
      )
      .orderBy(
        asc(productOptionValues.position),
        asc(productOptionValues.value),
      );
    return groups.map((group) => ({
      id: group.id,
      name: group.name,
      kind: group.kind,
      position: group.position,
      values: values
        .filter((v) => v.groupId === group.id)
        .map((v) => ({ id: v.id, value: v.value, position: v.position })),
    }));
  }

  async findGroup(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    groupId: string,
  ) {
    const [group] = await tx
      .select({ id: productOptionGroups.id, kind: productOptionGroups.kind })
      .from(productOptionGroups)
      .where(groupOf(storeId, productId, groupId))
      .limit(1);
    return group;
  }

  async createGroup(
    tx: TenantTransaction,
    storeId: string,
    data: NewOptionGroup,
  ): Promise<string> {
    try {
      const [group] = await tx
        .insert(productOptionGroups)
        .values({ storeId, ...data })
        .returning({ id: productOptionGroups.id });
      return group!.id;
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateOptionGroupNameError();
      throw error;
    }
  }

  async updateGroup(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    groupId: string,
    changes: { name?: string; position?: number },
  ): Promise<boolean> {
    try {
      const updated = await tx
        .update(productOptionGroups)
        .set(changes)
        .where(groupOf(storeId, productId, groupId))
        .returning({ id: productOptionGroups.id });
      return updated.length > 0;
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateOptionGroupNameError();
      throw error;
    }
  }

  async addValues(
    tx: TenantTransaction,
    storeId: string,
    groupId: string,
    values: { value: string; position?: number }[],
  ): Promise<void> {
    if (values.length === 0) return;
    try {
      await tx
        .insert(productOptionValues)
        .values(values.map((v) => ({ storeId, groupId, ...v })));
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateOptionValueError();
      throw error;
    }
  }

  async groupIsUsed(
    tx: TenantTransaction,
    storeId: string,
    groupId: string,
  ): Promise<boolean> {
    const [used] = await tx
      .select({ id: variantOptions.variantId })
      .from(variantOptions)
      .where(
        and(
          eq(variantOptions.storeId, storeId),
          eq(variantOptions.groupId, groupId),
        ),
      )
      .limit(1);
    return used !== undefined;
  }

  async valueIsUsed(
    tx: TenantTransaction,
    storeId: string,
    valueId: string,
  ): Promise<boolean> {
    const [used] = await tx
      .select({ id: variantOptions.variantId })
      .from(variantOptions)
      .where(
        and(
          eq(variantOptions.storeId, storeId),
          eq(variantOptions.optionValueId, valueId),
        ),
      )
      .limit(1);
    return used !== undefined;
  }

  async deleteGroup(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    groupId: string,
  ): Promise<void> {
    await tx
      .delete(productOptionValues)
      .where(
        and(
          eq(productOptionValues.storeId, storeId),
          eq(productOptionValues.groupId, groupId),
        ),
      );
    await tx
      .delete(productOptionGroups)
      .where(groupOf(storeId, productId, groupId));
  }

  async deleteValue(
    tx: TenantTransaction,
    storeId: string,
    groupId: string,
    valueId: string,
  ): Promise<boolean> {
    const deleted = await tx
      .delete(productOptionValues)
      .where(
        and(
          eq(productOptionValues.storeId, storeId),
          eq(productOptionValues.groupId, groupId),
          eq(productOptionValues.id, valueId),
        ),
      )
      .returning({ id: productOptionValues.id });
    return deleted.length > 0;
  }

  async groupIds(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<string[]> {
    const rows = await tx
      .select({ id: productOptionGroups.id })
      .from(productOptionGroups)
      .where(
        and(
          eq(productOptionGroups.storeId, storeId),
          eq(productOptionGroups.productId, productId),
        ),
      );
    return rows.map((row) => row.id);
  }

  variantSummaries(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<{ id: string; combinationKey: string; stock: number }[]> {
    return tx
      .select({
        id: productVariants.id,
        combinationKey: productVariants.combinationKey,
        stock: productVariants.stockQuantity,
      })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.storeId, storeId),
          eq(productVariants.productId, productId),
        ),
      );
  }
}
