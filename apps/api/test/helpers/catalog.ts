import { randomUUID } from 'node:crypto';
import { type Actor, type Harness } from './harness.js';

export const unique = () => randomUUID().slice(0, 8);

export interface SeedProduct {
  id: string;
  slug: string;
  variants: { id: string }[];
}

/** Creates a product, optionally with option groups and stocked variants, through the API. */
export async function seedProduct(
  h: Harness,
  actor: Actor,
  spec: {
    name: string;
    priceCents?: number | null;
    brand?: string;
    categoryIds?: string[];
    publish?: boolean;
    groups?: { name: string; kind?: 'GENERIC' | 'SIZE_BR'; values: string[] }[];
    /** One entry per variant: option values by group name, plus stock. */
    variants?: {
      options: Record<string, string>;
      stock?: number;
      priceOverrideCents?: number;
    }[];
    stock?: number;
    attributes?: Record<string, string | number | boolean>;
  },
): Promise<SeedProduct> {
  const created = await h.call(actor, 'POST', '/catalog/products', {
    name: spec.name,
    slug: `${spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${unique()}`,
    ...(spec.priceCents === null
      ? { priceOnRequest: true }
      : { priceCents: spec.priceCents ?? 1000 }),
    brand: spec.brand,
    categoryIds: spec.categoryIds,
    attributes: spec.attributes,
  });
  if (created.statusCode !== 201)
    throw new Error(`seed failed: ${created.body}`);
  const product = created.json();
  const variants: { id: string }[] = [];

  if (spec.groups) {
    const groupIds = new Map<string, Record<string, string>>();
    for (const group of spec.groups) {
      const response = await h.call(
        actor,
        'POST',
        `/catalog/products/${product.id}/options`,
        group,
      );
      if (response.statusCode !== 201)
        throw new Error(`group failed: ${response.body}`);
      const ids: Record<string, string> = {};
      for (const value of response.json().values as {
        id: string;
        value: string;
      }[]) {
        ids[value.value] = value.id;
      }
      groupIds.set(group.name, ids);
    }
    for (const variant of spec.variants ?? []) {
      const response = await h.call(
        actor,
        'POST',
        `/catalog/products/${product.id}/variants`,
        {
          optionValueIds: Object.entries(variant.options).map(
            ([group, value]) => groupIds.get(group)![value]!,
          ),
          initialStock: variant.stock,
          priceOverrideCents: variant.priceOverrideCents,
        },
      );
      if (response.statusCode !== 201)
        throw new Error(`variant failed: ${response.body}`);
      variants.push({ id: response.json().id });
    }
  } else {
    const [only] = (
      await h.call(actor, 'GET', `/catalog/products/${product.id}/variants`)
    ).json();
    variants.push({ id: only.id });
    if (spec.stock) {
      await h.call(
        actor,
        'POST',
        `/catalog/products/${product.id}/variants/${only.id}/stock-movements`,
        { type: 'IN', quantity: spec.stock },
      );
    }
  }
  if (spec.publish !== false) {
    const published = await h.call(
      actor,
      'PATCH',
      `/catalog/products/${product.id}/status`,
      { status: 'ACTIVE' },
    );
    if (published.statusCode !== 200)
      throw new Error(`publish failed: ${published.body}`);
  }
  return { id: product.id, slug: product.slug, variants };
}

export async function storeSlug(h: Harness, storeId: string): Promise<string> {
  const { rows } = await h.pool.query('SELECT slug FROM stores WHERE id = $1', [
    storeId,
  ]);
  return rows[0].slug as string;
}
