import { and, eq, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { products } from '../../../database/schema/index.js';

export interface ProductFilterInput {
  q?: string;
  status?: 'DRAFT' | 'ACTIVE' | 'HIDDEN';
  categoryId?: string;
  brand?: string;
  minPriceCents?: number;
  maxPriceCents?: number;
  available?: boolean;
  featured?: boolean;
  /** "Group:Value" pairs, e.g. "Cor:Azul". Values of one group are alternatives. */
  options?: string[];
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Parses "Group:Value" and groups the values by (lower-cased) group name. */
export function parseOptionFilters(options: string[]): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const option of options) {
    const at = option.indexOf(':');
    const group = option.slice(0, at).trim().toLowerCase();
    const value = option
      .slice(at + 1)
      .trim()
      .toLowerCase();
    if (at < 1 || !value) continue;
    groups.set(group, [...(groups.get(group) ?? []), value]);
  }
  return groups;
}

/** A product is available when at least one active variant has stock. */
export const availableVariantExists = (storeId: string): SQL =>
  sql`EXISTS (
    SELECT 1 FROM product_variants av
    WHERE av.store_id = ${storeId} AND av.product_id = "products"."id"
      AND av.is_active AND av.stock_quantity > 0
  )`;

/** The product has an active variant carrying one of the values of the group. */
const optionMatch = (storeId: string, group: string, values: string[]): SQL =>
  sql`EXISTS (
    SELECT 1
    FROM product_variants ov_v
    JOIN variant_options ov_vo
      ON ov_vo.store_id = ov_v.store_id AND ov_vo.variant_id = ov_v.id
    JOIN product_option_values ov_val
      ON ov_val.store_id = ov_vo.store_id AND ov_val.id = ov_vo.option_value_id
    JOIN product_option_groups ov_grp
      ON ov_grp.store_id = ov_vo.store_id AND ov_grp.id = ov_vo.group_id
    WHERE ov_v.store_id = ${storeId} AND ov_v.product_id = "products"."id"
      AND ov_v.is_active
      AND lower(ov_grp.name) = ${group}
      AND lower(ov_val.value) IN (${sql.join(
        values.map((value) => sql`${value}`),
        sql`, `,
      )})
  )`;

/**
 * Every filter is applied together with the store and the not-deleted rule, so
 * a query can never reach another store's products or removed ones.
 */
export function productFilters(
  storeId: string,
  input: ProductFilterInput,
  options: { publicOnly?: boolean } = {},
): SQL[] {
  const filters: SQL[] = [
    eq(products.storeId, storeId),
    isNull(products.deletedAt),
  ];
  if (options.publicOnly) filters.push(eq(products.status, 'ACTIVE'));
  else if (input.status) filters.push(eq(products.status, input.status));

  if (input.q) {
    const like = `%${escapeLike(input.q)}%`;
    filters.push(
      or(
        ilike(products.name, like),
        ilike(products.brand, like),
        ilike(products.sku, like),
      )!,
    );
  }
  if (input.brand) filters.push(ilike(products.brand, escapeLike(input.brand)));
  if (input.featured !== undefined) {
    filters.push(eq(products.isFeatured, input.featured));
  }
  if (input.minPriceCents !== undefined) {
    filters.push(sql`${products.priceCents} >= ${input.minPriceCents}`);
  }
  if (input.maxPriceCents !== undefined) {
    filters.push(sql`${products.priceCents} <= ${input.maxPriceCents}`);
  }
  if (input.categoryId) {
    filters.push(
      sql`EXISTS (
        SELECT 1 FROM product_categories pc
        WHERE pc.store_id = ${storeId} AND pc.product_id = "products"."id"
          AND pc.category_id = ${input.categoryId}
      )`,
    );
  }
  if (input.available !== undefined) {
    const available = availableVariantExists(storeId);
    filters.push(input.available ? available : sql`NOT (${available})`);
  }
  for (const [group, values] of parseOptionFilters(input.options ?? [])) {
    filters.push(optionMatch(storeId, group, values));
  }
  return filters;
}

export const allOf = (filters: SQL[]) => and(...filters);
