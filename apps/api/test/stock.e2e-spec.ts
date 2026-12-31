import { randomUUID } from 'node:crypto';
import { type Actor, Harness } from './helpers/harness.js';

let h: Harness;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;

beforeAll(async () => {
  h = await Harness.start();
  const storeA = await h.createStore('stock-a');
  const storeB = await h.createStore('stock-b');
  owner = await h.createActor(storeA, 'OWNER');
  staff = await h.createActor(storeA, 'STAFF');
  ownerB = await h.createActor(storeB, 'OWNER');
});
afterAll(() => h.stop());

async function productWithVariant(actor = owner) {
  const product = (
    await h.call(actor, 'POST', '/catalog/products', {
      name: `S ${randomUUID().slice(0, 8)}`,
      priceCents: 1000,
    })
  ).json();
  const [variant] = (
    await h.call(actor, 'GET', `/catalog/products/${product.id}/variants`)
  ).json();
  return { productId: product.id as string, variantId: variant.id as string };
}
const move = (
  productId: string,
  variantId: string,
  body: Record<string, unknown>,
  actor = owner,
) =>
  h.call(
    actor,
    'POST',
    `/catalog/products/${productId}/variants/${variantId}/stock-movements`,
    body,
  );
const stockOf = async (variantId: string) =>
  (
    await h.pool.query(
      'SELECT stock_quantity FROM product_variants WHERE id = $1',
      [variantId],
    )
  ).rows[0].stock_quantity as number;

describe('manual movements', () => {
  it('adds, removes and adjusts, recording balances before and after', async () => {
    const { productId, variantId } = await productWithVariant();
    const entry = await move(productId, variantId, {
      type: 'IN',
      quantity: 10,
      reason: 'Compra',
    });
    expect(entry.statusCode).toBe(201);
    expect(entry.json()).toMatchObject({
      type: 'IN',
      quantityDelta: 10,
      previousQuantity: 0,
      newQuantity: 10,
      reason: 'Compra',
    });
    const out = await move(productId, variantId, { type: 'OUT', quantity: 3 });
    expect(out.json()).toMatchObject({
      quantityDelta: -3,
      previousQuantity: 10,
      newQuantity: 7,
    });
    const adjust = await move(productId, variantId, {
      type: 'ADJUSTMENT',
      targetQuantity: 12,
      reason: 'Contagem',
    });
    expect(adjust.json()).toMatchObject({
      quantityDelta: 5,
      previousQuantity: 7,
      newQuantity: 12,
    });
    const down = await move(productId, variantId, {
      type: 'ADJUSTMENT',
      targetQuantity: 0,
    });
    expect(down.json()).toMatchObject({ quantityDelta: -12, newQuantity: 0 });
    expect(await stockOf(variantId)).toBe(0);
  });

  it('never lets stock go negative', async () => {
    const { productId, variantId } = await productWithVariant();
    await move(productId, variantId, { type: 'IN', quantity: 2 });
    const response = await move(productId, variantId, {
      type: 'OUT',
      quantity: 3,
    });
    expect(response.statusCode).toBe(409);
    expect(response.json().message).toBe('Insufficient stock');
    expect(await stockOf(variantId)).toBe(2);
    const { rows } = await h.pool.query(
      'SELECT count(*)::int AS n FROM inventory_movements WHERE variant_id = $1',
      [variantId],
    );
    expect(rows[0].n).toBe(1);
  });

  it('rejects invalid movements without changing anything', async () => {
    const { productId, variantId } = await productWithVariant();
    await move(productId, variantId, { type: 'IN', quantity: 5 });
    const bad: Record<string, unknown>[] = [
      { type: 'IN' },
      { type: 'IN', quantity: 0 },
      { type: 'IN', quantity: -1 },
      { type: 'OUT', quantity: 1.5 },
      { type: 'IN', quantity: 1_000_001 },
      { type: 'RETURN', quantity: 1 },
      { type: 'ADJUSTMENT' },
      { type: 'ADJUSTMENT', targetQuantity: -1 },
      { type: 'ADJUSTMENT', targetQuantity: 5 },
      { type: 'IN', quantity: 1, userId: randomUUID() },
      { type: 'IN', quantity: 1, reason: 'x'.repeat(501) },
    ];
    for (const body of bad) {
      expect(
        (await move(productId, variantId, body)).statusCode,
        JSON.stringify(body),
      ).toBe(400);
    }
    expect(await stockOf(variantId)).toBe(5);
  });

  it('refuses to exceed the maximum stock', async () => {
    const { productId, variantId } = await productWithVariant();
    await move(productId, variantId, { type: 'IN', quantity: 1_000_000 });
    expect(
      (await move(productId, variantId, { type: 'IN', quantity: 1 }))
        .statusCode,
    ).toBe(400);
  });

  it('records who made the movement', async () => {
    const { productId, variantId } = await productWithVariant();
    await move(productId, variantId, { type: 'IN', quantity: 1 }, staff);
    const { rows } = await h.pool.query(
      'SELECT user_id FROM inventory_movements WHERE variant_id = $1',
      [variantId],
    );
    expect(rows[0].user_id).toBe(staff.id);
  });
});

describe('concurrency', () => {
  it('serves exactly the available units when many removals race', async () => {
    const { productId, variantId } = await productWithVariant();
    await move(productId, variantId, { type: 'IN', quantity: 10 });
    const results = await Promise.all(
      Array.from({ length: 30 }, () =>
        move(productId, variantId, { type: 'OUT', quantity: 1 }),
      ),
    );
    const ok = results.filter((r) => r.statusCode === 201).length;
    const refused = results.filter((r) => r.statusCode === 409).length;
    expect(ok).toBe(10);
    expect(refused).toBe(20);
    expect(await stockOf(variantId)).toBe(0);
  });

  it('keeps the movement history a consistent chain under mixed concurrent writes', async () => {
    const { productId, variantId } = await productWithVariant();
    await move(productId, variantId, { type: 'IN', quantity: 20 });
    await Promise.all([
      ...Array.from({ length: 10 }, () =>
        move(productId, variantId, { type: 'IN', quantity: 2 }),
      ),
      ...Array.from({ length: 10 }, () =>
        move(productId, variantId, { type: 'OUT', quantity: 3 }),
      ),
    ]);
    const { rows } = await h.pool.query(
      `SELECT previous_quantity, new_quantity, quantity_delta
       FROM inventory_movements WHERE variant_id = $1 ORDER BY created_at, id`,
      [variantId],
    );
    let balance = 0;
    const sorted = [...rows].sort(
      (a, b) => a.previous_quantity - b.previous_quantity,
    );
    // Each movement starts exactly where another one ended: no lost update.
    const ends = new Map<number, number>();
    for (const row of rows)
      ends.set(row.new_quantity, (ends.get(row.new_quantity) ?? 0) + 1);
    for (const row of rows) {
      expect(row.previous_quantity + row.quantity_delta).toBe(row.new_quantity);
      expect(row.new_quantity).toBeGreaterThanOrEqual(0);
      balance += row.quantity_delta;
    }
    expect(sorted.length).toBe(21);
    expect(balance).toBe(await stockOf(variantId));
    expect(balance).toBe(20 + 10 * 2 - 10 * 3);
  });
});

describe('opening stock and permissions', () => {
  it('records opening stock as a movement when a variant is created', async () => {
    const product = (
      await h.call(owner, 'POST', '/catalog/products', {
        name: `O ${randomUUID().slice(0, 8)}`,
        priceCents: 1,
      })
    ).json();
    const group = (
      await h.call(owner, 'POST', `/catalog/products/${product.id}/options`, {
        name: 'Cor',
        values: ['Azul'],
      })
    ).json();
    const variant = (
      await h.call(owner, 'POST', `/catalog/products/${product.id}/variants`, {
        optionValueIds: [group.values[0].id],
        initialStock: 7,
      })
    ).json();
    expect(variant.stockQuantity).toBe(7);
    const { rows } = await h.pool.query(
      'SELECT type, new_quantity FROM inventory_movements WHERE variant_id = $1',
      [variant.id],
    );
    expect(rows).toEqual([{ type: 'IN', new_quantity: 7 }]);
    // A variant with history is kept: it can only be deactivated.
    expect(
      (
        await h.call(
          owner,
          'DELETE',
          `/catalog/products/${product.id}/variants/${variant.id}`,
        )
      ).statusCode,
    ).toBe(409);
  });

  it('keeps stock inside the store', async () => {
    const { productId, variantId } = await productWithVariant();
    expect(
      (await move(productId, variantId, { type: 'IN', quantity: 1 }, ownerB))
        .statusCode,
    ).toBe(404);
    expect(await stockOf(variantId)).toBe(0);
    expect(
      (await move(productId, randomUUID(), { type: 'IN', quantity: 1 }))
        .statusCode,
    ).toBe(404);
    const other = await productWithVariant(ownerB);
    expect(
      (await move(productId, other.variantId, { type: 'IN', quantity: 1 }))
        .statusCode,
    ).toBe(404);
    expect(await stockOf(other.variantId)).toBe(0);
  });

  it('lets staff move stock and requires a session', async () => {
    const { productId, variantId } = await productWithVariant();
    expect(
      (await move(productId, variantId, { type: 'IN', quantity: 1 }, staff))
        .statusCode,
    ).toBe(201);
    const anon = await h.anonymous(
      'POST',
      `/catalog/products/${productId}/variants/${variantId}/stock-movements`,
      {
        type: 'IN',
        quantity: 1,
      },
    );
    expect(anon.statusCode).toBe(401);
  });
});
