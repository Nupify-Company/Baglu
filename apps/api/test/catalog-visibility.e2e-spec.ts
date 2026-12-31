import { randomUUID } from 'node:crypto';
import { type Actor, Harness } from './helpers/harness.js';
import { seedProduct, storeSlug, unique } from './helpers/catalog.js';

let h: Harness;
let storeA: string;
let storeB: string;
let slugA: string;
let slugB: string;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;

beforeAll(async () => {
  h = await Harness.start();
  storeA = await h.createStore('vis-a');
  storeB = await h.createStore('vis-b');
  slugA = await storeSlug(h, storeA);
  slugB = await storeSlug(h, storeB);
  owner = await h.createActor(storeA, 'OWNER');
  staff = await h.createActor(storeA, 'STAFF');
  ownerB = await h.createActor(storeB, 'OWNER');
});
afterAll(() => h.stop());

const pub = (slug: string, path = '') =>
  h.anonymous('GET', `/public/stores/${slug}${path}`);
const status = (id: string, value: string, actor = owner) =>
  h.call(actor, 'PATCH', `/catalog/products/${id}/status`, { status: value });

describe('publishing, hiding and deleting', () => {
  it('keeps a new product private until it is published', async () => {
    const product = await seedProduct(h, owner, {
      name: 'Draft one',
      publish: false,
    });
    expect(
      (await h.call(owner, 'GET', `/catalog/products/${product.id}`)).json()
        .status,
    ).toBe('DRAFT');
    expect((await pub(slugA, `/products/${product.slug}`)).statusCode).toBe(
      404,
    );
    expect((await status(product.id, 'ACTIVE')).json().status).toBe('ACTIVE');
    expect((await pub(slugA, `/products/${product.slug}`)).statusCode).toBe(
      200,
    );
  });

  it('hides and republishes without losing anything', async () => {
    const product = await seedProduct(h, owner, { name: 'Hide me', stock: 3 });
    expect((await status(product.id, 'HIDDEN')).json().status).toBe('HIDDEN');
    expect((await pub(slugA, `/products/${product.slug}`)).statusCode).toBe(
      404,
    );
    const list = (await pub(slugA, '/products?pageSize=100')).json();
    expect(list.items.some((p: { id: string }) => p.id === product.id)).toBe(
      false,
    );
    // The admin still sees it.
    expect(
      (await h.call(owner, 'GET', `/catalog/products/${product.id}`))
        .statusCode,
    ).toBe(200);
    await status(product.id, 'ACTIVE');
    expect((await pub(slugA, `/products/${product.slug}`)).statusCode).toBe(
      200,
    );
    expect(
      (
        await h.call(owner, 'GET', `/catalog/products/${product.id}/variants`)
      ).json()[0].stockQuantity,
    ).toBe(3);
  });

  it('refuses to publish a product with nothing to sell', async () => {
    const product = await seedProduct(h, owner, {
      name: 'No variants',
      publish: false,
      groups: [{ name: 'Cor', values: ['Azul'] }],
      variants: [],
    });
    const response = await status(product.id, 'ACTIVE');
    expect(response.statusCode).toBe(409);
    expect(response.json().message).toBe(
      'Add at least one active variant before publishing',
    );
  });

  it('validates the status and the store', async () => {
    const product = await seedProduct(h, owner, {
      name: 'Validate',
      publish: false,
    });
    expect((await status(product.id, 'DELETED')).statusCode).toBe(400);
    expect((await status(product.id, 'active')).statusCode).toBe(400);
    expect((await status(product.id, 'ACTIVE', ownerB)).statusCode).toBe(404);
    expect((await status(product.id, 'ACTIVE', staff)).statusCode).toBe(200);
    expect((await status(randomUUID(), 'ACTIVE')).statusCode).toBe(404);
  });

  it('deletes a product everywhere but keeps its history', async () => {
    const sku = `DEL-${unique()}`;
    const created = (
      await h.call(owner, 'POST', '/catalog/products', {
        name: 'Doomed',
        slug: `doomed-${unique()}`,
        sku,
        priceCents: 1000,
      })
    ).json();
    const [variant] = (
      await h.call(owner, 'GET', `/catalog/products/${created.id}/variants`)
    ).json();
    await h.call(
      owner,
      'PATCH',
      `/catalog/products/${created.id}/variants/${variant.id}`,
      { sku: `V-${sku}` },
    );
    await h.call(
      owner,
      'POST',
      `/catalog/products/${created.id}/variants/${variant.id}/stock-movements`,
      {
        type: 'IN',
        quantity: 4,
        reason: 'before delete',
      },
    );
    await status(created.id, 'ACTIVE');
    const movementsBefore = (
      await h.pool.query(
        'SELECT count(*)::int AS n FROM inventory_movements WHERE variant_id = $1',
        [variant.id],
      )
    ).rows[0].n;

    expect(
      (await h.call(owner, 'DELETE', `/catalog/products/${created.id}`))
        .statusCode,
    ).toBe(204);

    expect(
      (await h.call(owner, 'GET', `/catalog/products/${created.id}`))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await h.call(owner, 'PATCH', `/catalog/products/${created.id}`, {
          name: 'x',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await h.call(owner, 'GET', `/catalog/products/${created.id}/variants`))
        .statusCode,
    ).toBe(404);
    const list = (
      await h.call(owner, 'GET', '/catalog/products?pageSize=100')
    ).json();
    expect(list.items.some((p: { id: string }) => p.id === created.id)).toBe(
      false,
    );
    expect((await pub(slugA, `/products/${created.slug}`)).statusCode).toBe(
      404,
    );
    expect(
      (await h.call(owner, 'DELETE', `/catalog/products/${created.id}`))
        .statusCode,
    ).toBe(404);

    // The rows and the stock history are still there.
    const row = (
      await h.pool.query(
        'SELECT deleted_at, status FROM products WHERE id = $1',
        [created.id],
      )
    ).rows[0];
    expect(row.deleted_at).not.toBeNull();
    const movementsAfter = (
      await h.pool.query(
        'SELECT count(*)::int AS n FROM inventory_movements WHERE variant_id = $1',
        [variant.id],
      )
    ).rows[0].n;
    expect(movementsAfter).toBe(movementsBefore);
    const history = (
      await h.call(
        owner,
        'GET',
        `/catalog/stock-movements?variantId=${variant.id}`,
      )
    ).json();
    expect(history.total).toBe(movementsBefore);
    expect(
      history.items.some(
        (m: { reason: string }) => m.reason === 'before delete',
      ),
    ).toBe(true);

    // And the slug and SKU can be used again.
    const again = await h.call(owner, 'POST', '/catalog/products', {
      name: 'Reborn',
      slug: created.slug,
      sku,
      priceCents: 1,
    });
    expect(again.statusCode).toBe(201);
  });

  it('cannot be deleted by another store', async () => {
    const product = await seedProduct(h, owner, { name: 'Protected' });
    expect(
      (await h.call(ownerB, 'DELETE', `/catalog/products/${product.id}`))
        .statusCode,
    ).toBe(404);
    expect(
      (await h.call(owner, 'GET', `/catalog/products/${product.id}`))
        .statusCode,
    ).toBe(200);
  });
});

describe('the public catalog', () => {
  it('shows the store without any administrative data', async () => {
    const response = await pub(slugA.toUpperCase());
    expect(response.statusCode).toBe(200);
    const store = response.json();
    expect(store).toMatchObject({ slug: slugA, storeType: 'PERFUME' });
    expect(Object.keys(store).sort()).toEqual([
      'appearance',
      'banners',
      'contact',
      'info',
      'name',
      'slug',
      'storeType',
    ]);
    expect(response.body).not.toMatch(
      /"id"|"status"|"storeId"|createdAt|passwordHash/,
    );
    expect(response.headers['cache-control']).toContain('public');
  });

  it('answers 404 the same way for unknown, inactive and suspended stores', async () => {
    const unknown = await pub('no-such-store');
    expect(unknown.statusCode).toBe(404);
    for (const state of ['SUSPENDED', 'INACTIVE']) {
      const id = await h.createStore(`pub-${state.toLowerCase()}`);
      const slug = await storeSlug(h, id);
      expect((await pub(slug)).statusCode).toBe(200);
      await h.pool.query('UPDATE stores SET status = $2 WHERE id = $1', [
        id,
        state,
      ]);
      for (const path of ['', '/products', '/categories']) {
        const response = await pub(slug, path);
        expect(response.statusCode, `${state} ${path}`).toBe(404);
        expect(response.json()).toEqual(unknown.json());
      }
    }
  });

  it('lists only published products, with availability and no internals', async () => {
    const store = await h.createStore('pub-list');
    const actor = await h.createActor(store, 'OWNER');
    const slug = await storeSlug(h, store);
    const inStock = await seedProduct(h, actor, {
      name: 'A in stock',
      priceCents: 2500,
      stock: 2,
      brand: 'Acme',
    });
    const soldOut = await seedProduct(h, actor, {
      name: 'C sold out',
      priceCents: 1500,
    });
    await seedProduct(h, actor, {
      name: 'Hidden draft',
      publish: false,
      stock: 9,
    });
    const inactiveVariant = await seedProduct(h, actor, {
      name: 'B inactive',
      stock: 5,
    });
    await h.call(
      actor,
      'PATCH',
      `/catalog/products/${inactiveVariant.id}/variants/${inactiveVariant.variants[0]!.id}`,
      { isActive: false },
    );

    const response = await pub(
      slug,
      '/products?sort=name&order=asc&pageSize=100',
    );
    expect(response.statusCode).toBe(200);
    const items = response.json().items as {
      name: string;
      available: boolean;
    }[];
    expect(items.map((p) => [p.name, p.available])).toEqual([
      ['A in stock', true],
      ['B inactive', false],
      ['C sold out', false],
    ]);
    expect(response.json().total).toBe(3);
    expect(response.body).not.toMatch(
      /stockQuantity|"status"|"sku"|storeId|deletedAt/,
    );
    expect(items.every((p) => !('stockQuantity' in p))).toBe(true);
    expect(inStock.id).not.toBe(soldOut.id);
  });

  it('shows a product with its options, variants and effective prices', async () => {
    const store = await h.createStore('pub-detail');
    const actor = await h.createActor(store, 'OWNER');
    const slug = await storeSlug(h, store);
    const category = (
      await h.call(actor, 'POST', '/catalog/categories', { name: 'Tênis' })
    ).json();
    const product = await seedProduct(h, actor, {
      name: 'Runner',
      priceCents: 20_000,
      categoryIds: [category.id],
      attributes: { material: 'mesh' },
      groups: [
        { name: 'Tamanho', kind: 'SIZE_BR', values: ['38', '39', '40'] },
        { name: 'Cor', values: ['Azul', 'Preto'] },
      ],
      variants: [
        { options: { Tamanho: '38', Cor: 'Azul' }, stock: 3 },
        {
          options: { Tamanho: '39', Cor: 'Azul' },
          stock: 0,
          priceOverrideCents: 22_000,
        },
        { options: { Tamanho: '39', Cor: 'Preto' }, stock: 1 },
      ],
    });
    const response = await pub(slug, `/products/${product.slug}`);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      name: 'Runner',
      priceCents: 20_000,
      available: true,
      attributes: { material: 'mesh' },
      categories: [{ name: 'Tênis', slug: 'tenis' }],
    });
    // Size 40 has no variant, so the shopper is not offered it.
    expect(
      body.options
        .find((g: { name: string }) => g.name === 'Tamanho')
        .values.map((v: { value: string }) => v.value),
    ).toEqual(['38', '39']);
    expect(body.variants).toHaveLength(3);
    const soldOutVariant = body.variants.find(
      (v: { inStock: boolean; priceCents: number }) => !v.inStock,
    );
    expect(soldOutVariant.priceCents).toBe(22_000);
    expect(
      body.variants.filter((v: { inStock: boolean }) => v.inStock),
    ).toHaveLength(2);
    expect(response.body).not.toMatch(
      /stockQuantity|"sku"|storeId|deletedAt|"status"/,
    );
  });

  it('lists only active categories, counting published products', async () => {
    const store = await h.createStore('pub-cats');
    const actor = await h.createActor(store, 'OWNER');
    const slug = await storeSlug(h, store);
    const shown = (
      await h.call(actor, 'POST', '/catalog/categories', { name: 'Shown' })
    ).json();
    await h.call(actor, 'POST', '/catalog/categories', {
      name: 'Off',
      isActive: false,
    });
    await seedProduct(h, actor, { name: 'In', categoryIds: [shown.id] });
    await seedProduct(h, actor, {
      name: 'Draft',
      categoryIds: [shown.id],
      publish: false,
    });
    const response = await pub(slug, '/categories');
    expect(response.json()).toEqual([
      expect.objectContaining({
        name: 'Shown',
        slug: 'shown',
        productCount: 1,
      }),
    ]);
    expect(response.body).not.toMatch(/storeId|isActive|suggestedOptionGroups/);
  });

  it("never mixes stores: a slug only reaches its own store's products", async () => {
    const product = await seedProduct(h, owner, { name: 'Only in A' });
    expect((await pub(slugA, `/products/${product.slug}`)).statusCode).toBe(
      200,
    );
    expect((await pub(slugB, `/products/${product.slug}`)).statusCode).toBe(
      404,
    );
    const listB = (await pub(slugB, '/products?pageSize=100')).json();
    expect(listB.items.some((p: { id: string }) => p.id === product.id)).toBe(
      false,
    );
    await seedProduct(h, ownerB, { name: 'Only in B' });
    const listA = (await pub(slugA, '/products?pageSize=100')).json();
    expect(
      listA.items.some((p: { name: string }) => p.name === 'Only in B'),
    ).toBe(false);
  });

  it('needs no login and sets no cookie', async () => {
    const response = await pub(slugA, '/products');
    expect(response.statusCode).toBe(200);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('rejects an unknown category and oversize pages', async () => {
    expect((await pub(slugA, '/products?category=nope')).json().total).toBe(0);
    expect((await pub(slugA, '/products?pageSize=500')).statusCode).toBe(400);
    expect((await pub(slugA, '/products?status=DRAFT')).statusCode).toBe(400);
  });

  it('does not let the anonymous lookup read any other store row', async () => {
    // The only RLS door opened for anonymous callers is "active store with this exact slug".
    const { rows } = await h.pool.query(
      "SELECT polname FROM pg_policy WHERE polrelid = 'stores'::regclass ORDER BY polname",
    );
    expect(rows.map((r) => r.polname)).toEqual([
      'stores_platform_read',
      'stores_platform_update',
      'stores_public_lookup',
      'stores_tenant_isolation',
    ]);
  });
});
