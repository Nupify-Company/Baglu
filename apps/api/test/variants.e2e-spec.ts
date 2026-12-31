import { randomUUID } from 'node:crypto';
import { type Actor, Harness } from './helpers/harness.js';

let h: Harness;
let storeA: string;
let storeB: string;
let owner: Actor;
let ownerB: Actor;

beforeAll(async () => {
  h = await Harness.start();
  storeA = await h.createStore('var-a');
  storeB = await h.createStore('var-b');
  owner = await h.createActor(storeA, 'OWNER');
  ownerB = await h.createActor(storeB, 'OWNER');
});
afterAll(() => h.stop());

const unique = () => randomUUID().slice(0, 8);
const newProduct = async (actor = owner) =>
  (
    await h.call(actor, 'POST', '/catalog/products', {
      name: `P ${unique()}`,
      priceCents: 1000,
    })
  ).json() as { id: string };
const variantsOf = async (productId: string, actor = owner) =>
  (
    await h.call(actor, 'GET', `/catalog/products/${productId}/variants`)
  ).json() as {
    id: string;
    sku: string | null;
    stockQuantity: number;
    options: { groupName: string; value: string; valueId: string }[];
  }[];
const addGroup = (
  productId: string,
  body: Record<string, unknown>,
  actor = owner,
) => h.call(actor, 'POST', `/catalog/products/${productId}/options`, body);

describe('a product without options', () => {
  it('has exactly one variant from the start', async () => {
    const product = await newProduct();
    const variants = await variantsOf(product.id);
    expect(variants).toHaveLength(1);
    expect(variants[0]).toMatchObject({ options: [], stockQuantity: 0 });
  });

  it('cannot get a second variant', async () => {
    const product = await newProduct();
    const second = await h.call(
      owner,
      'POST',
      `/catalog/products/${product.id}/variants`,
      {
        optionValueIds: [],
      },
    );
    expect(second.statusCode).toBe(409);
    expect(await variantsOf(product.id)).toHaveLength(1);
  });
});

describe('option groups', () => {
  it('creates a group with values and lists it', async () => {
    const product = await newProduct();
    const response = await addGroup(product.id, {
      name: 'Voltagem',
      values: ['110V', '220V', 'Bivolt'],
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      name: 'Voltagem',
      kind: 'GENERIC',
    });
    expect(
      response.json().values.map((v: { value: string }) => v.value),
    ).toEqual(['110V', '220V', 'Bivolt']);
    const list = await h.call(
      owner,
      'GET',
      `/catalog/products/${product.id}/options`,
    );
    expect(list.json()).toHaveLength(1);
  });

  it('accepts Brazilian sizes, including half sizes, and normalises them', async () => {
    const product = await newProduct();
    const response = await addGroup(product.id, {
      name: 'Tamanho',
      kind: 'SIZE_BR',
      values: ['38', '38,5', '39.0', '40.5'],
    });
    expect(response.statusCode).toBe(201);
    expect(
      response.json().values.map((v: { value: string }) => v.value),
    ).toEqual(['38', '38.5', '39', '40.5']);
  });

  it('rejects sizes that do not exist', async () => {
    for (const value of ['38.3', '9', '61', 'M', '38.55', '-38', '']) {
      const product = await newProduct();
      const response = await addGroup(product.id, {
        name: 'Tamanho',
        kind: 'SIZE_BR',
        values: [value],
      });
      expect(response.statusCode, value).toBe(400);
    }
  });

  it('merges repeated values and keeps group names unique per product', async () => {
    const product = await newProduct();
    const first = await addGroup(product.id, {
      name: 'Cor',
      values: ['Azul', 'azul', 'Verde'],
    });
    expect(first.json().values).toHaveLength(2);
    expect((await addGroup(product.id, { name: 'COR' })).statusCode).toBe(409);
    const other = await newProduct();
    expect((await addGroup(other.id, { name: 'Cor' })).statusCode).toBe(201);
  });

  it('adds and removes values, and renames the group', async () => {
    const product = await newProduct();
    const group = (
      await addGroup(product.id, { name: 'Cor', values: ['Azul'] })
    ).json();
    const added = await h.call(
      owner,
      'POST',
      `/catalog/products/${product.id}/options/${group.id}/values`,
      { value: 'Verde' },
    );
    expect(added.json().values).toHaveLength(2);
    const dup = await h.call(
      owner,
      'POST',
      `/catalog/products/${product.id}/options/${group.id}/values`,
      { value: 'AZUL' },
    );
    expect(dup.statusCode).toBe(409);
    const renamed = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${product.id}/options/${group.id}`,
      {
        name: 'Cor principal',
      },
    );
    expect(renamed.json().name).toBe('Cor principal');
    const green = added
      .json()
      .values.find((v: { value: string }) => v.value === 'Verde');
    expect(
      (
        await h.call(
          owner,
          'DELETE',
          `/catalog/products/${product.id}/options/${group.id}/values/${green.id}`,
        )
      ).statusCode,
    ).toBe(204);
  });
});

describe('variants', () => {
  async function shoeProduct() {
    const product = await newProduct();
    const size = (
      await addGroup(product.id, {
        name: 'Tamanho',
        kind: 'SIZE_BR',
        values: ['38', '38.5', '39'],
      })
    ).json();
    const color = (
      await addGroup(product.id, { name: 'Cor', values: ['Preto', 'Branco'] })
    ).json();
    const v = (group: typeof size, value: string) =>
      group.values.find((x: { value: string }) => x.value === value)
        .id as string;
    return { product, size, color, v };
  }

  it('replaces the automatic variant when the first option is added', async () => {
    const product = await newProduct();
    expect(await variantsOf(product.id)).toHaveLength(1);
    await addGroup(product.id, { name: 'Cor', values: ['Azul'] });
    expect(await variantsOf(product.id)).toHaveLength(0);
  });

  it('creates one variant per combination, with its own SKU, price and options', async () => {
    const { product, size, color, v } = await shoeProduct();
    const sku = `SKU-${unique()}`;
    const response = await h.call(
      owner,
      'POST',
      `/catalog/products/${product.id}/variants`,
      {
        optionValueIds: [v(size, '38.5'), v(color, 'Preto')],
        sku,
        priceOverrideCents: 15_000,
      },
    );
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      sku,
      priceOverrideCents: 15_000,
      stockQuantity: 0,
      isActive: true,
    });
    expect(
      response
        .json()
        .options.map(
          (o: { groupName: string; value: string }) =>
            `${o.groupName}=${o.value}`,
        ),
    ).toEqual(
      ['Cor=Preto', 'Tamanho=38.5'].sort((a, b) => a.localeCompare(b)).sort(),
    );
  });

  it('refuses a repeated combination, however the values are ordered', async () => {
    const { product, size, color, v } = await shoeProduct();
    const body = (ids: string[]) => ({ optionValueIds: ids });
    const first = await h.call(
      owner,
      'POST',
      `/catalog/products/${product.id}/variants`,
      body([v(size, '38'), v(color, 'Preto')]),
    );
    expect(first.statusCode).toBe(201);
    const again = await h.call(
      owner,
      'POST',
      `/catalog/products/${product.id}/variants`,
      body([v(color, 'Preto'), v(size, '38')]),
    );
    expect(again.statusCode).toBe(409);
    const other = await h.call(
      owner,
      'POST',
      `/catalog/products/${product.id}/variants`,
      body([v(size, '38'), v(color, 'Branco')]),
    );
    expect(other.statusCode).toBe(201);
  });

  it('requires exactly one value from each group, from this product only', async () => {
    const { product, size, color, v } = await shoeProduct();
    const foreign = await shoeProduct();
    const post = (ids: string[]) =>
      h.call(owner, 'POST', `/catalog/products/${product.id}/variants`, {
        optionValueIds: ids,
      });
    expect((await post([])).statusCode).toBe(400);
    expect((await post([v(size, '38')])).statusCode).toBe(400);
    expect((await post([v(size, '38'), v(size, '39')])).statusCode).toBe(400);
    expect(
      (await post([v(size, '38'), v(color, 'Preto'), v(color, 'Preto')]))
        .statusCode,
    ).toBe(400);
    expect(
      (await post([v(size, '38'), foreign.v(foreign.color, 'Preto')]))
        .statusCode,
    ).toBe(400);
    expect((await post([v(size, '38'), randomUUID()])).statusCode).toBe(400);
    expect((await post(['nope'])).statusCode).toBe(400);
  });

  it('keeps SKUs unique across the store, but not across stores', async () => {
    const { product, size, color, v } = await shoeProduct();
    const sku = `DUP-${unique()}`;
    const make = (key: string) =>
      h.call(owner, 'POST', `/catalog/products/${product.id}/variants`, {
        optionValueIds: [v(size, key), v(color, 'Preto')],
        sku,
      });
    expect((await make('38')).statusCode).toBe(201);
    expect((await make('39')).statusCode).toBe(409);
    const other = await newProduct(ownerB);
    expect(
      (
        await h.call(
          ownerB,
          'PATCH',
          `/catalog/products/${other.id}/variants/${(await variantsOf(other.id, ownerB))[0]!.id}`,
          { sku },
        )
      ).statusCode,
    ).toBe(200);
  });

  it('updates the SKU, price and active flag, and can clear the override', async () => {
    const product = await newProduct();
    const [variant] = await variantsOf(product.id);
    const patch = (body: Record<string, unknown>) =>
      h.call(
        owner,
        'PATCH',
        `/catalog/products/${product.id}/variants/${variant!.id}`,
        body,
      );
    expect(
      (await patch({ priceOverrideCents: 500, isActive: false })).json(),
    ).toMatchObject({
      priceOverrideCents: 500,
      isActive: false,
    });
    expect(
      (await patch({ priceOverrideCents: null })).json().priceOverrideCents,
    ).toBeNull();
    expect((await patch({ priceOverrideCents: -1 })).statusCode).toBe(400);
    expect((await patch({ stockQuantity: 5 })).statusCode).toBe(400);
    expect((await patch({ optionValueIds: [] })).statusCode).toBe(400);
  });

  it('refuses to remove an option that variants use, and removes it once they are gone', async () => {
    const { product, size, color, v } = await shoeProduct();
    const created = (
      await h.call(owner, 'POST', `/catalog/products/${product.id}/variants`, {
        optionValueIds: [v(size, '38'), v(color, 'Preto')],
      })
    ).json();
    expect(
      (
        await h.call(
          owner,
          'DELETE',
          `/catalog/products/${product.id}/options/${size.id}`,
        )
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await h.call(
          owner,
          'DELETE',
          `/catalog/products/${product.id}/options/${size.id}/values/${v(size, '38')}`,
        )
      ).statusCode,
    ).toBe(409);
    // Adding an option while variants exist would leave them incomplete.
    expect(
      (await addGroup(product.id, { name: 'Extra', values: ['x'] })).statusCode,
    ).toBe(409);
    expect(
      (
        await h.call(
          owner,
          'DELETE',
          `/catalog/products/${product.id}/variants/${created.id}`,
        )
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await h.call(
          owner,
          'DELETE',
          `/catalog/products/${product.id}/options/${size.id}`,
        )
      ).statusCode,
    ).toBe(204);
  });

  it('is isolated per store', async () => {
    const { product } = await shoeProduct();
    expect(
      (await h.call(ownerB, 'GET', `/catalog/products/${product.id}/variants`))
        .statusCode,
    ).toBe(404);
    expect(
      (await h.call(ownerB, 'GET', `/catalog/products/${product.id}/options`))
        .statusCode,
    ).toBe(404);
    expect(
      (await addGroup(product.id, { name: 'Intruder' }, ownerB)).statusCode,
    ).toBe(404);
    expect(
      (
        await h.call(
          ownerB,
          'POST',
          `/catalog/products/${product.id}/variants`,
          { optionValueIds: [] },
        )
      ).statusCode,
    ).toBe(404);
  });
});
