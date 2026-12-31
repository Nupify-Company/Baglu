import { randomUUID } from 'node:crypto';
import { type Actor, Harness } from './helpers/harness.js';

let h: Harness;
let storeA: string;
let storeB: string;
let owner: Actor;
let staff: Actor;
let otherOwner: Actor;

beforeAll(async () => {
  h = await Harness.start();
  storeA = await h.createStore('cat-a');
  storeB = await h.createStore('cat-b');
  owner = await h.createActor(storeA, 'OWNER');
  staff = await h.createActor(storeA, 'STAFF');
  otherOwner = await h.createActor(storeB, 'OWNER');
});
afterAll(() => h.stop());

const create = (actor: Actor, body: Record<string, unknown>) =>
  h.call(actor, 'POST', '/catalog/categories', body);

describe('creating', () => {
  it('derives the slug from the name, without accents', async () => {
    const response = await create(owner, { name: 'Tênis de Corrida' });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      slug: 'tenis-de-corrida',
      storeId: storeA,
      isActive: true,
      position: 0,
    });
  });

  it('keeps slugs unique within a store but not across stores', async () => {
    await create(owner, { name: 'Perfumes', slug: 'perfumes' });
    expect(
      (await create(owner, { name: 'Other', slug: 'perfumes' })).statusCode,
    ).toBe(409);
    expect(
      (await create(otherOwner, { name: 'Perfumes', slug: 'perfumes' }))
        .statusCode,
    ).toBe(201);
  });

  it('validates the input', async () => {
    for (const body of [
      {},
      { name: '' },
      { name: 'x'.repeat(101) },
      { name: 'ok', slug: 'Bad Slug' },
      { name: 'ok', position: -1 },
      { name: 'ok', isActive: 'yes' },
      { name: 'ok', storeId: storeB },
      { name: '!!!' },
    ]) {
      expect((await create(owner, body)).statusCode, JSON.stringify(body)).toBe(
        400,
      );
    }
  });

  it('writes into the active store whatever the body says', async () => {
    const response = await create(owner, {
      name: 'Mine',
      slug: `mine-${randomUUID().slice(0, 8)}`,
    });
    expect(response.json().storeId).toBe(storeA);
  });
});

describe('reading', () => {
  it('paginates, sorts and filters', async () => {
    const store = await h.createStore('cat-list');
    const actor = await h.createActor(store, 'OWNER');
    for (let i = 1; i <= 5; i++) {
      await create(actor, {
        name: `Item ${i}`,
        position: 10 - i,
        isActive: i !== 3,
      });
    }
    const first = (
      await h.call(actor, 'GET', '/catalog/categories?pageSize=2&page=1')
    ).json();
    expect(first.total).toBe(5);
    expect(first.items.map((c: { name: string }) => c.name)).toEqual([
      'Item 5',
      'Item 4',
    ]);
    const second = (
      await h.call(actor, 'GET', '/catalog/categories?pageSize=2&page=3')
    ).json();
    expect(second.items.map((c: { name: string }) => c.name)).toEqual([
      'Item 1',
    ]);

    const byName = (
      await h.call(
        actor,
        'GET',
        '/catalog/categories?sort=name&order=desc&pageSize=1',
      )
    ).json();
    expect(byName.items[0].name).toBe('Item 5');

    const inactive = (
      await h.call(actor, 'GET', '/catalog/categories?isActive=false')
    ).json();
    expect(inactive.items.map((c: { name: string }) => c.name)).toEqual([
      'Item 3',
    ]);

    const search = (
      await h.call(actor, 'GET', '/catalog/categories?q=em 2')
    ).json();
    expect(search.total).toBe(1);
  });

  it('treats LIKE wildcards in the search literally', async () => {
    const response = await h.call(owner, 'GET', '/catalog/categories?q=%25');
    expect(response.json().total).toBe(0);
  });

  it('limits the page size and rejects bad paging', async () => {
    for (const query of [
      'pageSize=101',
      'pageSize=0',
      'page=0',
      'page=abc',
      'sort=password',
      'order=sideways',
    ]) {
      expect(
        (await h.call(owner, 'GET', `/catalog/categories?${query}`)).statusCode,
        query,
      ).toBe(400);
    }
  });

  it('only shows the categories of the active store', async () => {
    const mine = (
      await h.call(owner, 'GET', '/catalog/categories?pageSize=100')
    ).json();
    expect(
      mine.items.every((c: { storeId: string }) => c.storeId === storeA),
    ).toBe(true);
    const theirs = (
      await create(otherOwner, { name: 'Secret', slug: 'secret-b' })
    ).json();
    expect(
      (await h.call(owner, 'GET', `/catalog/categories/${theirs.id}`))
        .statusCode,
    ).toBe(404);
  });
});

describe('changing and deleting', () => {
  it('updates fields, including the slug, and keeps uniqueness', async () => {
    const a = (
      await create(owner, { name: 'Update A', slug: 'update-a' })
    ).json();
    await create(owner, { name: 'Update B', slug: 'update-b' });
    const ok = await h.call(owner, 'PATCH', `/catalog/categories/${a.id}`, {
      name: 'Renamed',
      isActive: false,
    });
    expect(ok.json()).toMatchObject({
      name: 'Renamed',
      isActive: false,
      slug: 'update-a',
    });
    const clash = await h.call(owner, 'PATCH', `/catalog/categories/${a.id}`, {
      slug: 'update-b',
    });
    expect(clash.statusCode).toBe(409);
  });

  it('cannot touch a category of another store', async () => {
    const theirs = (
      await create(otherOwner, { name: 'Theirs', slug: 'theirs-x' })
    ).json();
    expect(
      (
        await h.call(owner, 'PATCH', `/catalog/categories/${theirs.id}`, {
          name: 'Hijack',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await h.call(owner, 'DELETE', `/catalog/categories/${theirs.id}`))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await h.call(otherOwner, 'GET', `/catalog/categories/${theirs.id}`)
      ).json().name,
    ).toBe('Theirs');
  });

  it('refuses to delete a category that still has products, then deletes it', async () => {
    const category = (
      await create(owner, { name: 'With product', slug: 'with-product' })
    ).json();
    const {
      rows: [product],
    } = await h.pool.query(
      "INSERT INTO products (store_id, gender, name, slug, price) VALUES ($1, 'UNISEX', 'P', $2, '1.00') RETURNING id",
      [storeA, randomUUID()],
    );
    await h.pool.query(
      'INSERT INTO product_categories (store_id, product_id, category_id) VALUES ($1, $2, $3)',
      [storeA, product.id, category.id],
    );
    expect(
      (await h.call(owner, 'DELETE', `/catalog/categories/${category.id}`))
        .statusCode,
    ).toBe(409);
    await h.pool.query(
      'DELETE FROM product_categories WHERE category_id = $1',
      [category.id],
    );
    expect(
      (await h.call(owner, 'DELETE', `/catalog/categories/${category.id}`))
        .statusCode,
    ).toBe(204);
    expect(
      (await h.call(owner, 'GET', `/catalog/categories/${category.id}`))
        .statusCode,
    ).toBe(404);
  });

  it('answers 400 for a malformed id', async () => {
    expect(
      (await h.call(owner, 'GET', '/catalog/categories/not-a-uuid')).statusCode,
    ).toBe(400);
  });
});

describe('authorisation', () => {
  it('lets staff read and write the catalog', async () => {
    expect((await h.call(staff, 'GET', '/catalog/categories')).statusCode).toBe(
      200,
    );
    expect(
      (await create(staff, { name: 'By staff', slug: 'by-staff' })).statusCode,
    ).toBe(201);
  });

  it('requires a session and a store the caller belongs to', async () => {
    expect((await h.anonymous('GET', '/catalog/categories')).statusCode).toBe(
      401,
    );
    expect(
      (await h.call(owner, 'GET', '/catalog/categories', undefined, storeB))
        .statusCode,
    ).toBe(403);
  });
});
