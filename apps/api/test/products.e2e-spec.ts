import { randomUUID } from 'node:crypto';
import { type Actor, Harness } from './helpers/harness.js';

let h: Harness;
let storeA: string;
let storeB: string;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;

beforeAll(async () => {
  h = await Harness.start();
  storeA = await h.createStore('prod-a');
  storeB = await h.createStore('prod-b');
  owner = await h.createActor(storeA, 'OWNER');
  staff = await h.createActor(storeA, 'STAFF');
  ownerB = await h.createActor(storeB, 'OWNER');
});
afterAll(() => h.stop());

const create = (actor: Actor, body: Record<string, unknown>) =>
  h.call(actor, 'POST', '/catalog/products', body);
const unique = () => randomUUID().slice(0, 8);

describe('creating', () => {
  it('stores a full product with prices in cents and free attributes', async () => {
    const response = await create(owner, {
      name: 'Perfume Árabe',
      brand: 'Lattafa',
      sku: `SKU-${unique()}`,
      condition: 'NEW',
      warranty: '30 dias',
      description: 'Um perfume.',
      priceCents: 19_990,
      compareAtPriceCents: 25_000,
      attributes: {
        notas_de_topo: 'bergamota',
        volume_ml: 100,
        importado: true,
      },
      isFeatured: true,
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      storeId: storeA,
      slug: 'perfume-arabe',
      status: 'DRAFT',
      priceCents: 19_990,
      compareAtPriceCents: 25_000,
      priceOnRequest: false,
      condition: 'NEW',
      attributes: {
        notas_de_topo: 'bergamota',
        volume_ml: 100,
        importado: true,
      },
      categoryIds: [],
      deletedAt: null,
    });
  });

  it('allows a price on request, which carries no price', async () => {
    const ok = await create(owner, {
      name: 'Sob consulta',
      priceOnRequest: true,
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json()).toMatchObject({ priceCents: null, priceOnRequest: true });
  });

  it('enforces the price rules with clear errors', async () => {
    const cases: Record<string, unknown>[] = [
      { name: 'x' },
      { name: 'x', priceCents: -1 },
      { name: 'x', priceCents: 1.5 },
      { name: 'x', priceCents: 2_000_000_001 },
      { name: 'x', priceCents: 1000, compareAtPriceCents: 999 },
      { name: 'x', priceOnRequest: true, priceCents: 1000 },
      { name: 'x', priceOnRequest: true, compareAtPriceCents: 1000 },
    ];
    for (const body of cases) {
      expect((await create(owner, body)).statusCode, JSON.stringify(body)).toBe(
        400,
      );
    }
  });

  it('validates the other fields and refuses unknown ones', async () => {
    const bad: Record<string, unknown>[] = [
      { name: '', priceCents: 1 },
      { name: 'x', priceCents: 1, condition: 'BROKEN' },
      { name: 'x', priceCents: 1, slug: 'Not A Slug' },
      { name: 'x', priceCents: 1, status: 'ACTIVE' },
      { name: 'x', priceCents: 1, storeId: storeB },
      { name: 'x', priceCents: 1, categoryIds: ['nope'] },
      { name: 'x', priceCents: 1, attributes: { 'Bad Key': 'v' } },
      { name: 'x', priceCents: 1, attributes: { ok: { nested: 1 } } },
      { name: 'x', priceCents: 1, attributes: { ok: 'y'.repeat(1001) } },
      { name: 'x', priceCents: 1, attributes: { ok: null } },
    ];
    for (const body of bad) {
      expect((await create(owner, body)).statusCode, JSON.stringify(body)).toBe(
        400,
      );
    }
  });

  it('keeps slugs and SKUs unique per store only', async () => {
    const sku = `SKU-${unique()}`;
    const slug = `slug-${unique()}`;
    expect(
      (await create(owner, { name: 'A', slug, sku, priceCents: 1 })).statusCode,
    ).toBe(201);
    const sameSlug = await create(owner, { name: 'B', slug, priceCents: 1 });
    expect(sameSlug.statusCode).toBe(409);
    expect(sameSlug.json().message).toBe('Product slug is already in use');
    const sameSku = await create(owner, { name: 'C', sku, priceCents: 1 });
    expect(sameSku.statusCode).toBe(409);
    expect(sameSku.json().message).toBe('Product SKU is already in use');
    expect(
      (await create(ownerB, { name: 'A', slug, sku, priceCents: 1 }))
        .statusCode,
    ).toBe(201);
  });
});

describe('categories', () => {
  it('links categories of the same store, and refuses other stores or unknown ones', async () => {
    const mine = (
      await h.call(owner, 'POST', '/catalog/categories', {
        name: `Cat ${unique()}`,
      })
    ).json();
    const theirs = (
      await h.call(ownerB, 'POST', '/catalog/categories', {
        name: `Cat ${unique()}`,
      })
    ).json();
    const ok = await create(owner, {
      name: 'Linked',
      priceCents: 1,
      categoryIds: [mine.id, mine.id],
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().categoryIds).toEqual([mine.id]);
    for (const categoryIds of [
      [theirs.id],
      [randomUUID()],
      [mine.id, theirs.id],
    ]) {
      const bad = await create(owner, {
        name: 'Bad',
        priceCents: 1,
        categoryIds,
      });
      expect(bad.statusCode).toBe(400);
    }
    // The failed attempts left nothing behind.
    const list = (await h.call(owner, 'GET', '/catalog/products?q=Bad')).json();
    expect(list.total).toBe(0);
  });

  it('replaces the links on update and keeps them when not mentioned', async () => {
    const a = (
      await h.call(owner, 'POST', '/catalog/categories', {
        name: `A ${unique()}`,
      })
    ).json();
    const b = (
      await h.call(owner, 'POST', '/catalog/categories', {
        name: `B ${unique()}`,
      })
    ).json();
    const product = (
      await create(owner, { name: 'Moves', priceCents: 1, categoryIds: [a.id] })
    ).json();
    const renamed = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${product.id}`,
      { name: 'Moves 2' },
    );
    expect(renamed.json().categoryIds).toEqual([a.id]);
    const moved = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${product.id}`,
      { categoryIds: [b.id] },
    );
    expect(moved.json().categoryIds).toEqual([b.id]);
    const cleared = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${product.id}`,
      { categoryIds: [] },
    );
    expect(cleared.json().categoryIds).toEqual([]);
  });
});

describe('updating', () => {
  it('judges the price rules on the resulting product', async () => {
    const product = (
      await create(owner, {
        name: 'Pricey',
        priceCents: 1000,
        compareAtPriceCents: 1500,
      })
    ).json();
    const patch = (body: Record<string, unknown>) =>
      h.call(owner, 'PATCH', `/catalog/products/${product.id}`, body);
    expect((await patch({ priceCents: 2000 })).statusCode).toBe(400);
    expect((await patch({ compareAtPriceCents: 900 })).statusCode).toBe(400);
    expect(
      (await patch({ priceCents: 2000, compareAtPriceCents: 2500 })).statusCode,
    ).toBe(200);
    const onRequest = await patch({ priceOnRequest: true });
    expect(onRequest.json()).toMatchObject({
      priceOnRequest: true,
      priceCents: null,
      compareAtPriceCents: null,
    });
    expect((await patch({ priceOnRequest: false })).statusCode).toBe(400);
    expect(
      (await patch({ priceOnRequest: false, priceCents: 500 })).json(),
    ).toMatchObject({
      priceOnRequest: false,
      priceCents: 500,
    });
  });

  it('cannot change the status or the store through a patch', async () => {
    const product = (
      await create(owner, { name: 'Locked', priceCents: 1 })
    ).json();
    const patch = (body: Record<string, unknown>) =>
      h.call(owner, 'PATCH', `/catalog/products/${product.id}`, body);
    expect((await patch({ status: 'ACTIVE' })).statusCode).toBe(400);
    expect((await patch({ storeId: storeB })).statusCode).toBe(400);
    expect((await patch({ deletedAt: null })).statusCode).toBe(400);
  });

  it('answers 409 when a slug or SKU collides', async () => {
    const first = (
      await create(owner, { name: 'One', priceCents: 1, sku: `S-${unique()}` })
    ).json();
    const second = (await create(owner, { name: 'Two', priceCents: 1 })).json();
    const clash = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${second.id}`,
      { slug: first.slug },
    );
    expect(clash.statusCode).toBe(409);
    const skuClash = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${second.id}`,
      { sku: first.sku },
    );
    expect(skuClash.statusCode).toBe(409);
  });
});

describe('isolation and permissions', () => {
  it("never shows or touches another store's product", async () => {
    const theirs = (
      await create(ownerB, { name: 'Theirs', priceCents: 1 })
    ).json();
    expect(
      (await h.call(owner, 'GET', `/catalog/products/${theirs.id}`)).statusCode,
    ).toBe(404);
    expect(
      (
        await h.call(owner, 'PATCH', `/catalog/products/${theirs.id}`, {
          name: 'Hijack',
        })
      ).statusCode,
    ).toBe(404);
    const list = (
      await h.call(owner, 'GET', '/catalog/products?pageSize=100')
    ).json();
    expect(
      list.items.every((p: { storeId: string }) => p.storeId === storeA),
    ).toBe(true);
    expect(
      (await h.call(ownerB, 'GET', `/catalog/products/${theirs.id}`)).json()
        .name,
    ).toBe('Theirs');
  });

  it('lets staff manage the catalog and refuses outsiders', async () => {
    expect(
      (await create(staff, { name: 'By staff', priceCents: 1 })).statusCode,
    ).toBe(201);
    expect((await h.anonymous('GET', '/catalog/products')).statusCode).toBe(
      401,
    );
    expect(
      (await h.call(owner, 'GET', '/catalog/products', undefined, storeB))
        .statusCode,
    ).toBe(403);
  });

  it('answers 400 for a malformed id', async () => {
    expect(
      (await h.call(owner, 'GET', '/catalog/products/nope')).statusCode,
    ).toBe(400);
  });
});

describe('listing', () => {
  it('paginates, searches and sorts by price', async () => {
    const store = await h.createStore('prod-list');
    const actor = await h.createActor(store, 'OWNER');
    for (const [name, priceCents] of [
      ['Cheap', 100],
      ['Mid', 500],
      ['Rich', 900],
    ] as const) {
      await create(actor, {
        name,
        priceCents,
        brand: name === 'Mid' ? 'Acme_1' : undefined,
      });
    }
    const names = (query: string) =>
      h
        .call(actor, 'GET', `/catalog/products?${query}`)
        .then((r) => (r.json().items as { name: string }[]).map((p) => p.name));
    expect(await names('sort=price&order=asc')).toEqual([
      'Cheap',
      'Mid',
      'Rich',
    ]);
    expect(await names('sort=price&order=desc&pageSize=2')).toEqual([
      'Rich',
      'Mid',
    ]);
    expect(await names('sort=price&order=desc&pageSize=2&page=2')).toEqual([
      'Cheap',
    ]);
    expect(await names('q=acme_')).toEqual(['Mid']);
    expect(await names('q=%25')).toEqual([]);
    expect(
      (await h.call(actor, 'GET', '/catalog/products?pageSize=101')).statusCode,
    ).toBe(400);
    expect(
      (await h.call(actor, 'GET', '/catalog/products?sort=hack')).statusCode,
    ).toBe(400);
  });
});

describe('category templates per store type', () => {
  it.each([
    ['PERFUME', 'Perfumes'],
    ['ELECTRONICS', 'Eletrônicos'],
    ['APPAREL_FOOTWEAR', 'Calçados'],
  ] as const)(
    'creates the starting categories of a %s store',
    async (storeType, expected) => {
      const { StoreProvisioningService } =
        await import('../src/modules/stores/store-provisioning.service.js');
      const id = unique();
      const result = await h.app.get(StoreProvisioningService).provision({
        storeName: 'Template',
        slug: `tpl-${id}`,
        storeType,
        ownerName: 'Owner',
        ownerEmail: `tpl-${id}@example.com`,
      });
      h.storeIds.push(result.storeId);
      h.emails.push(`tpl-${id}@example.com`);
      const { rows } = await h.pool.query(
        'SELECT name, suggested_option_groups, attribute_fields FROM categories WHERE store_id = $1 ORDER BY position',
        [result.storeId],
      );
      expect(rows.map((r) => r.name)).toContain(expected);
      const main = rows.find((r) => r.name === expected);
      expect(
        main.attribute_fields.length + main.suggested_option_groups.length,
      ).toBeGreaterThan(0);
    },
  );

  it('lets the store adjust the suggestions, and validates them', async () => {
    const category = (
      await h.call(owner, 'POST', '/catalog/categories', {
        name: `Custom ${unique()}`,
        suggestedOptionGroups: [
          { name: 'Cor', kind: 'GENERIC', values: ['Azul'] },
        ],
        attributeFields: [{ key: 'material', label: 'Material', type: 'text' }],
      })
    ).json();
    expect(category.suggestedOptionGroups).toHaveLength(1);
    const changed = await h.call(
      owner,
      'PATCH',
      `/catalog/categories/${category.id}`,
      {
        suggestedOptionGroups: [],
      },
    );
    expect(changed.json().suggestedOptionGroups).toEqual([]);
    for (const body of [
      { suggestedOptionGroups: [{ name: 'X', kind: 'WEIRD', values: [] }] },
      { attributeFields: [{ key: 'Bad Key', label: 'x', type: 'text' }] },
      { attributeFields: [{ key: 'k', label: 'x', type: 'object' }] },
    ]) {
      expect(
        (
          await h.call(
            owner,
            'PATCH',
            `/catalog/categories/${category.id}`,
            body,
          )
        ).statusCode,
      ).toBe(400);
    }
  });
});
