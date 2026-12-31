import { randomUUID } from 'node:crypto';
import { type Actor, Harness } from './helpers/harness.js';

let h: Harness;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let productId: string;
let variantId: string;
let otherVariantId: string;
let otherProductId: string;

const move = (
  product: string,
  variant: string,
  body: Record<string, unknown>,
  actor = owner,
) =>
  h.call(
    actor,
    'POST',
    `/catalog/products/${product}/variants/${variant}/stock-movements`,
    body,
  );
const history = (query = '', actor = owner) =>
  h.call(actor, 'GET', `/catalog/stock-movements${query}`);

async function productWithVariant(actor: Actor) {
  const product = (
    await h.call(actor, 'POST', '/catalog/products', {
      name: `H ${randomUUID().slice(0, 8)}`,
      priceCents: 1,
    })
  ).json();
  const [variant] = (
    await h.call(actor, 'GET', `/catalog/products/${product.id}/variants`)
  ).json();
  return { productId: product.id as string, variantId: variant.id as string };
}

beforeAll(async () => {
  h = await Harness.start();
  const storeA = await h.createStore('hist-a');
  const storeB = await h.createStore('hist-b');
  owner = await h.createActor(storeA, 'OWNER');
  staff = await h.createActor(storeA, 'STAFF');
  ownerB = await h.createActor(storeB, 'OWNER');
  ({ productId, variantId } = await productWithVariant(owner));
  ({ productId: otherProductId, variantId: otherVariantId } =
    await productWithVariant(owner));
  await move(productId, variantId, {
    type: 'IN',
    quantity: 10,
    reason: 'Compra',
  });
  await move(
    productId,
    variantId,
    { type: 'OUT', quantity: 4, reason: 'Venda balcão' },
    staff,
  );
  await move(productId, variantId, {
    type: 'ADJUSTMENT',
    targetQuantity: 5,
    reason: 'Contagem',
  });
  await move(otherProductId, otherVariantId, { type: 'IN', quantity: 1 });
});
afterAll(() => h.stop());

describe('stock history', () => {
  it('lists newest first with the actor, the date and both balances', async () => {
    const response = await history(`?variantId=${variantId}`);
    expect(response.statusCode).toBe(200);
    const page = response.json();
    expect(page.total).toBe(3);
    expect(page.items.map((m: { type: string }) => m.type)).toEqual([
      'ADJUSTMENT',
      'OUT',
      'IN',
    ]);
    expect(page.items[1]).toMatchObject({
      type: 'OUT',
      quantityDelta: -4,
      previousQuantity: 10,
      newQuantity: 6,
      reason: 'Venda balcão',
      actor: { id: staff.id, name: 'STAFF' },
      variant: { id: variantId },
      product: { id: productId },
    });
    expect(Date.parse(page.items[1].createdAt)).not.toBeNaN();
    expect(response.body).not.toMatch(/email|hash|password/i);
  });

  it('filters by product, variant, type and period', async () => {
    const byProduct = (await history(`?productId=${otherProductId}`)).json();
    expect(byProduct.total).toBe(1);
    expect(
      (await history('?type=OUT'))
        .json()
        .items.every((m: { type: string }) => m.type === 'OUT'),
    ).toBe(true);
    expect((await history('?from=2999-01-01')).json().total).toBe(0);
    expect((await history('?to=2000-01-01')).json().total).toBe(0);
    expect(
      (await history('?from=2000-01-01&to=2999-01-01')).json().total,
    ).toBeGreaterThanOrEqual(4);
    expect((await history('?type=BOGUS')).statusCode).toBe(400);
    expect((await history('?variantId=nope')).statusCode).toBe(400);
    expect((await history('?from=yesterday')).statusCode).toBe(400);
  });

  it('paginates with a capped page size', async () => {
    const first = (
      await history(`?variantId=${variantId}&pageSize=2&page=1`)
    ).json();
    const second = (
      await history(`?variantId=${variantId}&pageSize=2&page=2`)
    ).json();
    expect(first.items).toHaveLength(2);
    expect(second.items).toHaveLength(1);
    expect(first.total).toBe(3);
    expect((await history('?pageSize=101')).statusCode).toBe(400);
    expect((await history('?page=0')).statusCode).toBe(400);
  });

  it('chains balances: each entry starts where the previous one ended', async () => {
    const items = (await history(`?variantId=${variantId}&pageSize=100`)).json()
      .items as {
      previousQuantity: number;
      newQuantity: number;
    }[];
    const oldestFirst = [...items].reverse();
    for (let i = 1; i < oldestFirst.length; i++) {
      expect(oldestFirst[i]!.previousQuantity).toBe(
        oldestFirst[i - 1]!.newQuantity,
      );
    }
  });

  it('is limited to the store, and readable by staff', async () => {
    expect((await history('', ownerB)).json().total).toBe(0);
    expect(
      (await history(`?variantId=${variantId}`, ownerB)).json().total,
    ).toBe(0);
    expect((await history(`?variantId=${variantId}`, staff)).json().total).toBe(
      3,
    );
    expect(
      (await h.anonymous('GET', '/catalog/stock-movements')).statusCode,
    ).toBe(401);
  });

  it('cannot be edited or deleted through the API', async () => {
    const { rows } = await h.pool.query(
      'SELECT id FROM inventory_movements WHERE variant_id = $1 LIMIT 1',
      [variantId],
    );
    for (const method of ['PATCH', 'PUT', 'DELETE'] as const) {
      const response = await h.call(
        owner,
        method,
        `/catalog/stock-movements/${rows[0].id}`,
        {},
      );
      expect([404, 405], method).toContain(response.statusCode);
    }
  });
});
