import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';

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

export interface NewOptionGroup {
  productId: string;
  name: string;
  kind: 'GENERIC' | 'SIZE_BR';
  position?: number;
}

export class DuplicateOptionGroupNameError extends Error {}
export class DuplicateOptionValueError extends Error {}

/** The option groups of a product (Size, Colour...) and their values. */
export abstract class OptionsRepository {
  abstract listGroups(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<OptionGroup[]>;

  abstract findGroup(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    groupId: string,
  ): Promise<{ id: string; kind: 'GENERIC' | 'SIZE_BR' } | undefined>;

  /** @throws DuplicateOptionGroupNameError */
  abstract createGroup(
    tx: TenantTransaction,
    storeId: string,
    data: NewOptionGroup,
  ): Promise<string>;

  /** @returns false when the group does not exist on the product. */
  abstract updateGroup(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    groupId: string,
    changes: { name?: string; position?: number },
  ): Promise<boolean>;

  /** @throws DuplicateOptionValueError */
  abstract addValues(
    tx: TenantTransaction,
    storeId: string,
    groupId: string,
    values: { value: string; position?: number }[],
  ): Promise<void>;

  /** True when some variant picks this group. */
  abstract groupIsUsed(
    tx: TenantTransaction,
    storeId: string,
    groupId: string,
  ): Promise<boolean>;

  /** True when some variant picks this value. */
  abstract valueIsUsed(
    tx: TenantTransaction,
    storeId: string,
    valueId: string,
  ): Promise<boolean>;

  /** Removes the group together with its values. */
  abstract deleteGroup(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
    groupId: string,
  ): Promise<void>;

  /** @returns false when the value does not exist in the group. */
  abstract deleteValue(
    tx: TenantTransaction,
    storeId: string,
    groupId: string,
    valueId: string,
  ): Promise<boolean>;

  abstract groupIds(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<string[]>;

  /** Basic facts about each variant, used to decide whether options can be added. */
  abstract variantSummaries(
    tx: TenantTransaction,
    storeId: string,
    productId: string,
  ): Promise<{ id: string; combinationKey: string; stock: number }[]>;
}
