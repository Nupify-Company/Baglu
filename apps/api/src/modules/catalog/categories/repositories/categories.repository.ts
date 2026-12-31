import type { Page } from '../../../../common/http/pagination.js';
import type {
  AttributeField,
  SuggestedOptionGroup,
} from '../../../../database/schema/index.js';
import type { TenantTransaction } from '../../../tenancy/tenant-database.service.js';

export type { AttributeField, SuggestedOptionGroup };

export interface Category {
  id: string;
  storeId: string;
  name: string;
  slug: string;
  description: string | null;
  position: number;
  suggestedOptionGroups: SuggestedOptionGroup[];
  attributeFields: AttributeField[];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewCategory {
  name: string;
  slug: string;
  description?: string | null;
  position?: number;
  isActive?: boolean;
  suggestedOptionGroups?: SuggestedOptionGroup[];
  attributeFields?: AttributeField[];
}

export type CategoryChanges = Partial<Omit<NewCategory, never>>;

export interface CategoryFilter {
  q?: string;
  isActive?: boolean;
  sort: 'position' | 'name' | 'createdAt';
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export class DuplicateCategorySlugError extends Error {}

/** A store's product categories. */
export abstract class CategoriesRepository {
  abstract list(
    tx: TenantTransaction,
    storeId: string,
    filter: CategoryFilter,
  ): Promise<Page<Category>>;

  abstract findById(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    options?: { lock?: boolean },
  ): Promise<Category | undefined>;

  /** @throws DuplicateCategorySlugError */
  abstract create(
    tx: TenantTransaction,
    storeId: string,
    data: NewCategory,
  ): Promise<Category>;

  /** Several at once, used for the starting categories of a new store. */
  abstract createMany(
    tx: TenantTransaction,
    storeId: string,
    data: NewCategory[],
  ): Promise<void>;

  /** @throws DuplicateCategorySlugError */
  abstract update(
    tx: TenantTransaction,
    storeId: string,
    id: string,
    changes: CategoryChanges,
  ): Promise<Category | undefined>;

  abstract countProducts(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<number>;

  abstract delete(
    tx: TenantTransaction,
    storeId: string,
    id: string,
  ): Promise<void>;
}
