import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import { lockProduct } from '../product-lookup.js';
import { ProductsRepository } from '../products/repositories/products.repository.js';
import { VariantsRepository } from '../variants/repositories/variants.repository.js';
import type {
  CreateOptionGroupDto,
  CreateOptionValueDto,
  UpdateOptionGroupDto,
} from './dto/option.dto.js';
import { normalizeOptionValue } from './option-values.js';
import {
  DuplicateOptionGroupNameError,
  DuplicateOptionValueError,
  type OptionGroup,
  type OptionValue,
  OptionsRepository,
} from './repositories/options.repository.js';

export type { OptionGroup, OptionValue };

export const GROUP_NAME_TAKEN =
  'This product already has an option with that name';
export const VALUE_TAKEN = 'This option already has that value';
export const HAS_VARIANTS = 'Remove the variants that use this option first';

@Injectable()
export class OptionsService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly options: OptionsRepository,
    private readonly products: ProductsRepository,
    private readonly variants: VariantsRepository,
  ) {}

  list(tenant: TenantContext, productId: string): Promise<OptionGroup[]> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      await lockProduct(this.products, tx, tenant.storeId, productId);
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
    return this.guarded(() =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(this.products, tx, tenant.storeId, productId);
        await this.makeRoomForOptions(tx, tenant.storeId, productId);
        const groupId = await this.options.createGroup(tx, tenant.storeId, {
          productId,
          name: dto.name.trim(),
          kind,
          position: dto.position,
        });
        await this.options.addValues(
          tx,
          tenant.storeId,
          groupId,
          values.map((value, position) => ({ value, position })),
        );
        const groups = await this.loadGroups(tx, tenant.storeId, productId);
        return groups.find((g) => g.id === groupId)!;
      }),
    );
  }

  async updateGroup(
    tenant: TenantContext,
    productId: string,
    groupId: string,
    dto: UpdateOptionGroupDto,
  ): Promise<OptionGroup> {
    return this.guarded(() =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(this.products, tx, tenant.storeId, productId);
        const changes = {
          ...(dto.name !== undefined && { name: dto.name.trim() }),
          ...(dto.position !== undefined && { position: dto.position }),
        };
        if (Object.keys(changes).length > 0) {
          const found = await this.options.updateGroup(
            tx,
            tenant.storeId,
            productId,
            groupId,
            changes,
          );
          if (!found) throw new NotFoundException('Option not found');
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
      await lockProduct(this.products, tx, tenant.storeId, productId);
      await this.requireGroup(tx, tenant.storeId, productId, groupId);
      if (await this.options.groupIsUsed(tx, tenant.storeId, groupId)) {
        throw new ConflictException(HAS_VARIANTS);
      }
      await this.options.deleteGroup(tx, tenant.storeId, productId, groupId);
    });
  }

  async addValue(
    tenant: TenantContext,
    productId: string,
    groupId: string,
    dto: CreateOptionValueDto,
  ): Promise<OptionGroup> {
    return this.guarded(() =>
      this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
        await lockProduct(this.products, tx, tenant.storeId, productId);
        const group = await this.requireGroup(
          tx,
          tenant.storeId,
          productId,
          groupId,
        );
        const value = normalizeOptionValue(group.kind, dto.value);
        await this.options.addValues(tx, tenant.storeId, groupId, [
          { value, position: dto.position },
        ]);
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
      await lockProduct(this.products, tx, tenant.storeId, productId);
      await this.requireGroup(tx, tenant.storeId, productId, groupId);
      if (await this.options.valueIsUsed(tx, tenant.storeId, valueId)) {
        throw new ConflictException(HAS_VARIANTS);
      }
      const deleted = await this.options.deleteValue(
        tx,
        tenant.storeId,
        groupId,
        valueId,
      );
      if (!deleted) throw new NotFoundException('Option value not found');
    });
  }

  loadGroups(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<OptionGroup[]> {
    return this.options.listGroups(tx, storeId, productId);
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
    const variants = await this.options.variantSummaries(
      tx,
      storeId,
      productId,
    );
    if (variants.length === 0) return;
    const [only] = variants;
    const untouched =
      variants.length === 1 && only!.combinationKey === '' && only!.stock === 0;
    if (!untouched) throw new ConflictException(HAS_VARIANTS);
    if (await this.variants.hasStockMovements(tx, storeId, only!.id)) {
      throw new ConflictException(HAS_VARIANTS);
    }
    await this.variants.delete(tx, storeId, productId, only!.id);
  }

  private async requireGroup(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    groupId: string,
  ) {
    const group = await this.options.findGroup(tx, storeId, productId, groupId);
    if (!group) throw new NotFoundException('Option not found');
    return group;
  }

  private async guarded<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof DuplicateOptionValueError)
        throw new ConflictException(VALUE_TAKEN);
      if (error instanceof DuplicateOptionGroupNameError)
        throw new ConflictException(GROUP_NAME_TAKEN);
      throw error;
    }
  }
}
