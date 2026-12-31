import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { isUniqueViolation } from '../../../common/http/db-errors.js';
import {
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
import type {
  CreateOptionGroupDto,
  CreateOptionValueDto,
  UpdateOptionGroupDto,
} from './dto/option.dto.js';
import { normalizeOptionValue } from './option-values.js';

export interface OptionValue {
  id: string;
  value: string;
  position: number;
}
export interface OptionGroup {
  id: string;
  name: string;
  kind: 'GENERIC' | 'SIZE_BR';
  position: number;
  values: OptionValue[];
}

export const GROUP_NAME_TAKEN =
  'This product already has an option with that name';
export const VALUE_TAKEN = 'This option already has that value';
export const HAS_VARIANTS = 'Remove the variants that use this option first';

@Injectable()
export class OptionsService {
  constructor(private readonly tenants: TenantDatabase) {}

  list(tenant: TenantContext, productId: string): Promise<OptionGroup[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await this.ensureProduct(tx, tenant.storeId, productId);
      return this.loadGroups(tx, tenant.storeId, productId);
    });
  }

  async createGroup(
    tenant: TenantContext,
    productId: string,
    dto: CreateOptionGroupDto,
  ): Promise<OptionGroup> {
    const kind = dto.kind ?? 'GENERIC';
    const values = [
      ...new Map(
        (dto.values ?? []).map((raw) => {
          const value = normalizeOptionValue(kind, raw);
          return [value.toLowerCase(), value] as const;
        }),
      ).values(),
    ];
    return this.guarded(VALUE_TAKEN, GROUP_NAME_TAKEN, () =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(tx, tenant.storeId, productId);
        await this.makeRoomForOptions(tx, tenant.storeId, productId);
        const [group] = await tx
          .insert(productOptionGroups)
          .values({
            storeId: tenant.storeId,
            productId,
            name: dto.name.trim(),
            kind,
            position: dto.position,
          })
          .returning();
        if (values.length > 0) {
          await tx.insert(productOptionValues).values(
            values.map((value, position) => ({
              storeId: tenant.storeId,
              groupId: group!.id,
              value,
              position,
            })),
          );
        }
        const groups = await this.loadGroups(tx, tenant.storeId, productId);
        return groups.find((g) => g.id === group!.id)!;
      }),
    );
  }

  async updateGroup(
    tenant: TenantContext,
    productId: string,
    groupId: string,
    dto: UpdateOptionGroupDto,
  ): Promise<OptionGroup> {
    return this.guarded(VALUE_TAKEN, GROUP_NAME_TAKEN, () =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(tx, tenant.storeId, productId);
        const changes = {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.position !== undefined && { position: dto.position }),
        };
        if (Object.keys(changes).length > 0) {
          const updated = await tx
            .update(productOptionGroups)
            .set(changes)
            .where(this.groupWhere(tenant.storeId, productId, groupId))
            .returning({ id: productOptionGroups.id });
          if (updated.length === 0)
            throw new NotFoundException('Option not found');
        }
        const groups = await this.loadGroups(tx, tenant.storeId, productId);
        const group = groups.find((g) => g.id === groupId);
        if (!group) throw new NotFoundException('Option not found');
        return group;
      }),
    );
  }

  async deleteGroup(
    tenant: TenantContext,
    productId: string,
    groupId: string,
  ): Promise<void> {
    await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(tx, tenant.storeId, productId);
      await this.requireGroup(tx, tenant.storeId, productId, groupId);
      if (await this.groupIsUsed(tx, tenant.storeId, groupId)) {
        throw new ConflictException(HAS_VARIANTS);
      }
      await tx
        .delete(productOptionValues)
        .where(
          and(
            eq(productOptionValues.storeId, tenant.storeId),
            eq(productOptionValues.groupId, groupId),
          ),
        );
      await tx
        .delete(productOptionGroups)
        .where(this.groupWhere(tenant.storeId, productId, groupId));
    });
  }

  async addValue(
    tenant: TenantContext,
    productId: string,
    groupId: string,
    dto: CreateOptionValueDto,
  ): Promise<OptionGroup> {
    return this.guarded(VALUE_TAKEN, GROUP_NAME_TAKEN, () =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(tx, tenant.storeId, productId);
        const group = await this.requireGroup(
          tx,
          tenant.storeId,
          productId,
          groupId,
        );
        const value = normalizeOptionValue(group.kind, dto.value);
        await tx.insert(productOptionValues).values({
          storeId: tenant.storeId,
          groupId,
          value,
          position: dto.position,
        });
        const groups = await this.loadGroups(tx, tenant.storeId, productId);
        return groups.find((g) => g.id === groupId)!;
      }),
    );
  }

  async deleteValue(
    tenant: TenantContext,
    productId: string,
    groupId: string,
    valueId: string,
  ): Promise<void> {
    await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(tx, tenant.storeId, productId);
      await this.requireGroup(tx, tenant.storeId, productId, groupId);
      const [used] = await tx
        .select({ id: variantOptions.variantId })
        .from(variantOptions)
        .where(
          and(
            eq(variantOptions.storeId, tenant.storeId),
            eq(variantOptions.optionValueId, valueId),
          ),
        )
        .limit(1);
      if (used) throw new ConflictException(HAS_VARIANTS);
      const deleted = await tx
        .delete(productOptionValues)
        .where(
          and(
            eq(productOptionValues.storeId, tenant.storeId),
            eq(productOptionValues.groupId, groupId),
            eq(productOptionValues.id, valueId),
          ),
        )
        .returning({ id: productOptionValues.id });
      if (deleted.length === 0)
        throw new NotFoundException('Option value not found');
    });
  }

  /**
   * Adding the first options to a product replaces its automatic single
   * variant, but only while that variant is untouched. Otherwise the caller
   * must remove the variants first, so no variant is left without a value for
   * the new option.
   */
  private async makeRoomForOptions(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<void> {
    const variants = await tx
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
    if (variants.length === 0) return;
    const [only] = variants;
    const untouched =
      variants.length === 1 && only!.combinationKey === '' && only!.stock === 0;
    if (!untouched) throw new ConflictException(HAS_VARIANTS);
    const moved = await tx.execute(
      sql`SELECT 1 FROM inventory_movements WHERE store_id = ${storeId} AND variant_id = ${only!.id} LIMIT 1`,
    );
    if (moved.rows.length > 0) throw new ConflictException(HAS_VARIANTS);
    await tx
      .delete(productVariants)
      .where(
        and(
          eq(productVariants.storeId, storeId),
          eq(productVariants.id, only!.id),
        ),
      );
  }

  private groupWhere(storeId: string, productId: string, groupId: string) {
    return and(
      eq(productOptionGroups.storeId, storeId),
      eq(productOptionGroups.productId, productId),
      eq(productOptionGroups.id, groupId),
    );
  }

  private async requireGroup(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    groupId: string,
  ) {
    const [group] = await tx
      .select()
      .from(productOptionGroups)
      .where(this.groupWhere(storeId, productId, groupId))
      .limit(1);
    if (!group) throw new NotFoundException('Option not found');
    return group;
  }

  private async groupIsUsed(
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
    return Boolean(used);
  }

  private async ensureProduct(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<void> {
    await lockProduct(tx, storeId, productId);
  }

  async loadGroups(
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

  private async guarded<T>(
    valueTaken: string,
    groupTaken: string,
    work: () => Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (isUniqueViolation(error)) {
        const constraint =
          (error as { cause?: { constraint?: string } }).cause?.constraint ??
          '';
        throw new ConflictException(
          constraint.includes('value') ? valueTaken : groupTaken,
        );
      }
      if (error instanceof BadRequestException) throw error;
      throw error;
    }
  }
}
