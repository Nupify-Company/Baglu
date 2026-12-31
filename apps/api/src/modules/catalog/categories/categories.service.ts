import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, sql, type SQL } from 'drizzle-orm';
import { isUniqueViolation } from '../../../common/http/db-errors.js';
import { type Page, pageOffset } from '../../../common/http/pagination.js';
import { slugify } from '../../../common/http/slugify.js';
import {
  categories,
  productCategories,
} from '../../../database/schema/index.js';
import { TenantDatabase } from '../../tenancy/tenant-database.service.js';
import type { TenantContext } from '../../tenancy/tenant.guard.js';
import type {
  CreateCategoryDto,
  ListCategoriesQueryDto,
  UpdateCategoryDto,
} from './dto/category.dto.js';

export type Category = typeof categories.$inferSelect;

export const SLUG_TAKEN_MESSAGE = 'Category slug is already in use';
export const CATEGORY_IN_USE_MESSAGE = 'Category still has products';

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class CategoriesService {
  constructor(private readonly tenants: TenantDatabase) {}

  list(
    tenant: TenantContext,
    query: ListCategoriesQueryDto,
  ): Promise<Page<Category>> {
    return this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const filters: SQL[] = [eq(categories.storeId, tenant.storeId)];
      if (query.q) {
        filters.push(ilike(categories.name, `%${escapeLike(query.q)}%`));
      }
      if (query.isActive !== undefined) {
        filters.push(eq(categories.isActive, query.isActive));
      }
      const where = and(...filters);
      const column = {
        position: categories.position,
        name: categories.name,
        createdAt: categories.createdAt,
      }[query.sort];
      const direction = query.order === 'desc' ? desc : asc;

      const [{ total }] = await tx
        .select({ total: count() })
        .from(categories)
        .where(where);
      const items = await tx
        .select()
        .from(categories)
        .where(where)
        .orderBy(direction(column), asc(categories.id))
        .limit(query.pageSize)
        .offset(pageOffset(query));
      return { items, page: query.page, pageSize: query.pageSize, total };
    });
  }

  async get(tenant: TenantContext, id: string): Promise<Category> {
    const [category] = await this.tenants.run(
      { storeId: tenant.storeId },
      (tx) =>
        tx
          .select()
          .from(categories)
          .where(
            and(eq(categories.storeId, tenant.storeId), eq(categories.id, id)),
          )
          .limit(1),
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
      const [created] = await this.tenants.run(
        { storeId: tenant.storeId },
        (tx) =>
          tx
            .insert(categories)
            .values({
              storeId: tenant.storeId,
              name: dto.name.trim(),
              slug,
              description: dto.description,
              position: dto.position,
              isActive: dto.isActive,
              suggestedOptionGroups: dto.suggestedOptionGroups,
              attributeFields: dto.attributeFields,
            })
            .returning(),
      );
      return created!;
    } catch (error) {
      if (isUniqueViolation(error)) {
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
    const changes = {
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
      const [updated] = await this.tenants.run(
        { storeId: tenant.storeId },
        (tx) =>
          tx
            .update(categories)
            .set({ ...changes, updatedAt: sql`now()` })
            .where(
              and(
                eq(categories.storeId, tenant.storeId),
                eq(categories.id, id),
              ),
            )
            .returning(),
      );
      if (!updated) throw new NotFoundException('Category not found');
      return updated;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(SLUG_TAKEN_MESSAGE);
      }
      throw error;
    }
  }

  async remove(tenant: TenantContext, id: string): Promise<void> {
    await this.tenants.run({ storeId: tenant.storeId }, async (tx) => {
      const [category] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(eq(categories.storeId, tenant.storeId), eq(categories.id, id)),
        )
        .for('update')
        .limit(1);
      if (!category) throw new NotFoundException('Category not found');
      const [linked] = await tx
        .select({ n: count() })
        .from(productCategories)
        .where(
          and(
            eq(productCategories.storeId, tenant.storeId),
            eq(productCategories.categoryId, id),
          ),
        );
      if (linked!.n > 0) throw new ConflictException(CATEGORY_IN_USE_MESSAGE);
      await tx
        .delete(categories)
        .where(
          and(eq(categories.storeId, tenant.storeId), eq(categories.id, id)),
        );
    });
  }
}
