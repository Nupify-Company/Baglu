import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Page } from '../../../common/http/pagination.js';
import { slugify } from '../../../common/http/slugify.js';
import { TenantDatabase } from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import type {
  CreateCategoryDto,
  ListCategoriesQueryDto,
  UpdateCategoryDto,
} from './dto/category.dto.js';
import {
  CategoriesRepository,
  type Category,
  type CategoryChanges,
  DuplicateCategorySlugError,
} from './repositories/categories.repository.js';

export type { Category };

export const SLUG_TAKEN_MESSAGE = 'Category slug is already in use';
export const CATEGORY_IN_USE_MESSAGE = 'Category still has products';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly tenants: TenantDatabase,
    private readonly categories: CategoriesRepository,
  ) {}

  list(
    tenant: TenantContext,
    query: ListCategoriesQueryDto,
  ): Promise<Page<Category>> {
    return this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.categories.list(tx, tenant.storeId, query),
    );
  }

  async get(tenant: TenantContext, id: string): Promise<Category> {
    const category = await this.tenants.run({ storeId: tenant.storeId }, (tx) =>
      this.categories.findById(tx, tenant.storeId, id),
    );
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  async create(
    tenant: TenantContext,
    dto: CreateCategoryDto,
  ): Promise<Category> {
    const slug = dto.slug ?? slugify(dto.name);
    if (!slug) throw new BadRequestException('Could not derive a slug');
    try {
      return await this.tenants.run({ storeId: tenant.storeId }, (tx) =>
        this.categories.create(tx, tenant.storeId, {
          name: dto.name.trim(),
          slug,
          description: dto.description,
          position: dto.position,
          isActive: dto.isActive,
          suggestedOptionGroups: dto.suggestedOptionGroups,
          attributeFields: dto.attributeFields,
        }),
      );
    } catch (error) {
      if (error instanceof DuplicateCategorySlugError) {
        throw new ConflictException(SLUG_TAKEN_MESSAGE);
      }
      throw error;
    }
  }

  async update(
    tenant: TenantContext,
    id: string,
    dto: UpdateCategoryDto,
  ): Promise<Category> {
    const changes: CategoryChanges = {
      ...(dto.name !== undefined && { name: dto.name.trim() }),
      ...(dto.slug !== undefined && { slug: dto.slug }),
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.position !== undefined && { position: dto.position }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      ...(dto.suggestedOptionGroups !== undefined && {
        suggestedOptionGroups: dto.suggestedOptionGroups,
      }),
      ...(dto.attributeFields !== undefined && {
        attributeFields: dto.attributeFields,
      }),
    };
    if (Object.keys(changes).length === 0) return this.get(tenant, id);
    try {
      const updated = await this.tenants.run(
        { storeId: tenant.storeId },
        (tx) => this.categories.update(tx, tenant.storeId, id, changes),
      );
      if (!updated) throw new NotFoundException('Category not found');
      return updated;
    } catch (error) {
      if (error instanceof DuplicateCategorySlugError) {
        throw new ConflictException(SLUG_TAKEN_MESSAGE);
      }
      throw error;
    }
  }

  async remove(tenant: TenantContext, id: string): Promise<void> {
    await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const category = await this.categories.findById(tx, tenant.storeId, id, {
        lock: true,
      });
      if (!category) throw new NotFoundException('Category not found');
      if ((await this.categories.countProducts(tx, tenant.storeId, id)) > 0) {
        throw new ConflictException(CATEGORY_IN_USE_MESSAGE);
      }
      await this.categories.delete(tx, tenant.storeId, id);
    });
  }
}
