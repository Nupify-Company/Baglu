import { type Actor, Harness } from './helpers/harness.js';
import { seedProduct, storeSlug } from './helpers/catalog.js';

let h: Harness;
let owner: Actor;
let ownerB: Actor;
let slug: string;
let shoes: string;
let clothes: string;

beforeAll(async () => {
  h = await Harness.start();
  const store = await h.createStore('search-a');
  const storeB = await h.createStore('search-b');
  slug = await storeSlug(h, store);
  owner = await h.createActor(store, 'OWNER');
  ownerB = await h.createActor(storeB, 'OWNER');
  shoes = (
    await h.call(owner, 'POST', '/catalog/categories', { name: 'Shoes' })
  ).json().id;
  clothes = (
    await h.call(owner, 'POST', '/catalog/categories', { name: 'Clothes' })
  ).json().id;

  await seedProduct(h, owner, {
    name: 'Alpha Runner',
    brand: 'Nike',
    priceCents: 10_000,
    categoryIds: [shoes],
    groups: [
      { name: 'Tamanho', kind: 'SIZE_BR', values: ['38', '39'] },
      { name: 'Cor', values: ['Azul', 'Preto'] },
    ],
    variants: [
      { options: { Tamanho: '38', Cor: 'Azul' }, stock: 5 },
      { options: { Tamanho: '39', Cor: 'Preto' }, stock: 0 },
    ],
  });
  await seedProduct(h, owner, {
    name: 'Beta Shirt',
    brand: 'Adidas',
    priceCents: 5_000,
    categoryIds: [clothes],
    groups: [{ name: 'Tamanho', values: ['P', 'M'] }],
    variants: [
      { options: { Tamanho: 'P' }, stock: 3 },
      { options: { Tamanho: 'M' }, stock: 0 },
    ],
  });
  await seedProduct(h, owner, {
    name: 'Gamma Watch',
    brand: 'Nike',
    priceCents: null,
    stock: 0,
  });
  await seedProduct(h, owner, {
    name: 'Delta Draft',
    brand: 'Nike',
    priceCents: 7_000,
    publish: false,
    stock: 4,
  });
  await seedProduct(h, ownerB, {
    name: 'Alpha Foreign',
    brand: 'Nike',
    priceCents: 10_000,
    stock: 9,
  });
});
afterAll(() => h.stop());

/** Defaults first, then the test's own parameters override them. */
const withDefaults = (query: string) => {
  const params = new URLSearchParams({
    pageSize: '100',
    sort: 'name',
    order: 'asc',
  });
  for (const [key, value] of new URLSearchParams(query)) {
    if (['pageSize', 'sort', 'order', 'page'].includes(key))
      params.set(key, value);
    else params.append(key, value);
  }
  return params.toString();
};
type Result = { items: { name: string }[]; total: number };
const admin = async (query: string) =>
  (
    await h.call(owner, 'GET', `/catalog/products?${withDefaults(query)}`)
  ).json() as Result;
const publicList = async (query: string) =>
  (
    await h.anonymous(
      'GET',
      `/public/stores/${slug}/products?${withDefaults(query)}`,
    )
  ).json() as Result;
const names = (page: { items: { name: string }[] }) =>
  page.items.map((p) => p.name);

describe.each([
  ['admin list', admin, 4],
  ['public list', publicList, 3],
])('filters on the %s', (_label, search, all) => {
  it('returns everything visible without filters', async () => {
    expect((await search('')).total).toBe(all);
  });

  it('filters by brand, ignoring case', async () => {
    const nike = names(await search('brand=nike'));
    expect(nike).toContain('Alpha Runner');
    expect(nike).toContain('Gamma Watch');
    expect(nike).not.toContain('Beta Shirt');
    expect(nike).not.toContain('Alpha Foreign');
    expect(names(await search('brand=ni'))).toEqual([]);
    expect(names(await search('brand=%25'))).toEqual([]);
  });

  it('filters by price range, leaving out products sold on request', async () => {
    expect(names(await search('minPriceCents=6000'))).toEqual(
      expect.arrayContaining(['Alpha Runner']),
    );
    expect(names(await search('minPriceCents=6000'))).not.toContain(
      'Beta Shirt',
    );
    expect(names(await search('maxPriceCents=6000'))).toEqual(['Beta Shirt']);
    expect(
      names(await search('minPriceCents=5000&maxPriceCents=10000')),
    ).toEqual(expect.arrayContaining(['Alpha Runner', 'Beta Shirt']));
    expect(names(await search('minPriceCents=0'))).not.toContain('Gamma Watch');
  });

  it('filters by availability', async () => {
    const available = names(await search('available=true'));
    expect(available).toEqual(
      expect.arrayContaining(['Alpha Runner', 'Beta Shirt']),
    );
    expect(available).not.toContain('Gamma Watch');
    expect(names(await search('available=false'))).toContain('Gamma Watch');
    expect(names(await search('available=false'))).not.toContain(
      'Alpha Runner',
    );
  });

  it('filters by the value of any option group', async () => {
    expect(names(await search('option=Cor:Azul'))).toEqual(['Alpha Runner']);
    expect(names(await search('option=cor:azul'))).toEqual(['Alpha Runner']);
    expect(names(await search('option=Tamanho:38'))).toEqual(['Alpha Runner']);
    expect(names(await search('option=Tamanho:P'))).toEqual(['Beta Shirt']);
    // Values of one group are alternatives; different groups must all match.
    expect(names(await search('option=Tamanho:38&option=Tamanho:P'))).toEqual([
      'Alpha Runner',
      'Beta Shirt',
    ]);
    expect(names(await search('option=Tamanho:38&option=Cor:Azul'))).toEqual([
      'Alpha Runner',
    ]);
    expect(names(await search('option=Tamanho:P&option=Cor:Azul'))).toEqual([]);
    expect(names(await search('option=Cor:Verde'))).toEqual([]);
  });

  it('filters by search text, treating wildcards literally', async () => {
    expect(names(await search('q=runner'))).toEqual(['Alpha Runner']);
    expect(names(await search('q=ADIDAS'))).toEqual(['Beta Shirt']);
    expect(names(await search('q=%25'))).toEqual([]);
    expect(names(await search('q=a_pha'))).toEqual([]);
  });

  it('combines filters', async () => {
    expect(
      names(await search('brand=nike&available=true&option=Cor:Azul')),
    ).toEqual(['Alpha Runner']);
    expect(names(await search('brand=adidas&available=false'))).toEqual([]);
  });

  it('rejects malformed filters', async () => {
    for (const query of [
      'option=nocolon',
      'option=%3Aempty',
      'minPriceCents=-1',
      'minPriceCents=abc',
      'maxPriceCents=2000000001',
      'available=maybe',
      'pageSize=101',
      'sort=password',
      `option=${Array.from({ length: 11 }, (_, i) => `G${i}:v`).join('&option=')}`,
    ]) {
      const response =
        _label === 'admin list'
          ? await h.call(owner, 'GET', `/catalog/products?${query}`)
          : await h.anonymous(
              'GET',
              `/public/stores/${slug}/products?${query}`,
            );
      expect(response.statusCode, query).toBe(400);
    }
  });

  it('is not fooled by SQL in any filter', async () => {
    for (const query of [
      "q=' OR 1=1 --",
      "brand='; DROP TABLE products;--",
      "option=Cor:x') OR 1=1 --",
      "option=x') OR 1=1 --:v",
    ]) {
      const response =
        _label === 'admin list'
          ? await h.call(owner, 'GET', `/catalog/products?${query}`)
          : await h.anonymous(
              'GET',
              `/public/stores/${slug}/products?${query}`,
            );
      expect(response.statusCode, query).toBe(200);
      expect(response.json().total, query).toBe(0);
    }
  });

  it('paginates consistently with the total', async () => {
    const first = await search('pageSize=2&page=1');
    const second = await search('pageSize=2&page=2');
    expect(first.total).toBe(all);
    expect(first.items).toHaveLength(2);
    expect(names(first)).not.toEqual(names(second));
    expect(first.items.length + second.items.length).toBe(all);
  });
});

describe('admin-only filters', () => {
  it('filters by status and category', async () => {
    expect(names(await admin('status=DRAFT'))).toEqual(['Delta Draft']);
    expect(names(await admin('status=ACTIVE')).sort()).toEqual([
      'Alpha Runner',
      'Beta Shirt',
      'Gamma Watch',
    ]);
    expect(names(await admin(`categoryId=${shoes}`))).toEqual(['Alpha Runner']);
    expect(names(await admin(`categoryId=${clothes}&brand=nike`))).toEqual([]);
    expect(
      (await h.call(owner, 'GET', '/catalog/products?categoryId=nope'))
        .statusCode,
    ).toBe(400);
    expect(
      (await h.call(owner, 'GET', '/catalog/products?status=ALL')).statusCode,
    ).toBe(400);
  });

  it('filters the public list by category slug, and ignores inactive ones', async () => {
    expect(names(await publicList('category=shoes'))).toEqual(['Alpha Runner']);
    expect(names(await publicList('category=clothes'))).toEqual(['Beta Shirt']);
    expect(names(await publicList('category=missing'))).toEqual([]);
    await h.call(owner, 'PATCH', `/catalog/categories/${clothes}`, {
      isActive: false,
    });
    expect(names(await publicList('category=clothes'))).toEqual([]);
    await h.call(owner, 'PATCH', `/catalog/categories/${clothes}`, {
      isActive: true,
    });
  });

  it('never returns another store, whatever the filter', async () => {
    for (const query of [
      '',
      'brand=nike',
      'q=alpha',
      'available=true',
      'minPriceCents=1',
    ]) {
      expect(names(await admin(query))).not.toContain('Alpha Foreign');
      expect(names(await publicList(query))).not.toContain('Alpha Foreign');
    }
    const theirs = (
      await h.call(ownerB, 'GET', '/catalog/products?q=alpha')
    ).json();
    expect(theirs.items.map((p: { name: string }) => p.name)).toEqual([
      'Alpha Foreign',
    ]);
  });

  it('sorts by price with products on request last when ascending', async () => {
    expect(names(await admin('sort=price&order=asc&status=ACTIVE'))).toEqual([
      'Beta Shirt',
      'Alpha Runner',
      'Gamma Watch',
    ]);
  });
});
