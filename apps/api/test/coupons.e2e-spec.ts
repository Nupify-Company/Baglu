import { type Actor, Harness } from './helpers/harness.js';
import { seedProduct, storeSlug, unique } from './helpers/catalog.js';

let h: Harness;
let slug: string;
let owner: Actor;
let admin: Actor;
let staff: Actor;
let ownerB: Actor;

beforeAll(async () => {
  h = await Harness.start();
  const store = await h.createStore('coupons-a');
  const storeB = await h.createStore('coupons-b');
  slug = await storeSlug(h, store);
  owner = await h.createActor(store, 'OWNER');
  admin = await h.createActor(store, 'ADMIN');
  staff = await h.createActor(store, 'STAFF');
  ownerB = await h.createActor(storeB, 'OWNER');
});
afterAll(() => h.stop());

const code = () => `T${unique().toUpperCase()}`;
const create = (body: Record<string, unknown>, actor = owner) =>
  h.call(actor, 'POST', '/coupons', body);
const customer = { customerName: 'Maria Silva', customerPhone: '11988887777' };
const product = (price: number, stock = 100) =>
  seedProduct(h, owner, { name: `Cp ${unique()}`, priceCents: price, stock });
const order = (variantId: string, quantity: number, couponCode?: string) =>
  h.anonymous('POST', `/public/stores/${slug}/orders`, {
    ...customer,
    items: [{ variantId, quantity }],
    couponCode,
  });
const quote = (variantId: string, quantity: number, couponCode?: string) =>
  h.anonymous('POST', `/public/stores/${slug}/orders/quote`, {
    items: [{ variantId, quantity }],
    couponCode,
  });
const future = () => new Date(Date.now() + 86_400_000).toISOString();

describe('managing coupons', () => {
  it('creates, reads, edits and lists coupons, in upper case', async () => {
    const c = code();
    const created = await create({
      code: ` ${c.toLowerCase()} `,
      type: 'PERCENT',
      value: 10,
      maxUses: 5,
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      code: c,
      type: 'PERCENT',
      value: 10,
      maxUses: 5,
      usedCount: 0,
      isActive: true,
    });
    expect(created.json()).not.toHaveProperty('storeId');
    const id = created.json().id;
    expect((await h.call(staff, 'GET', `/coupons/${id}`)).json().code).toBe(c);
    const edited = await h.call(admin, 'PATCH', `/coupons/${id}`, {
      value: 15,
      expiresAt: future(),
      maxUses: null,
    });
    expect(edited.json()).toMatchObject({ value: 15, maxUses: null });
    expect(edited.json().expiresAt).not.toBeNull();
    expect(
      (await h.call(owner, 'GET', '/coupons?active=true'))
        .json()
        .items.some((x: { id: string }) => x.id === id),
    ).toBe(true);
    await h.call(owner, 'PATCH', `/coupons/${id}`, { isActive: false });
    expect(
      (await h.call(owner, 'GET', '/coupons?active=true'))
        .json()
        .items.some((x: { id: string }) => x.id === id),
    ).toBe(false);
  });

  it('validates the code, the value and the dates', async () => {
    for (const body of [
      { code: 'AB', type: 'PERCENT', value: 10 },
      { code: 'has space', type: 'PERCENT', value: 10 },
      { code: "x'; drop", type: 'PERCENT', value: 10 },
      { code: code(), type: 'PERCENT', value: 0 },
      { code: code(), type: 'PERCENT', value: 101 },
      { code: code(), type: 'FIXED', value: -5 },
      { code: code(), type: 'FIXED', value: 10.5 },
      { code: code(), type: 'OTHER', value: 10 },
      { code: code(), type: 'PERCENT', value: 10, maxUses: 0 },
      { code: code(), type: 'PERCENT', value: 10, expiresAt: '2000-01-01' },
      { code: code(), type: 'PERCENT', value: 10, expiresAt: 'tomorrow' },
      { code: code(), type: 'PERCENT', value: 10, extra: 1 },
    ]) {
      expect((await create(body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    const c = (
      await create({ code: code(), type: 'PERCENT', value: 10 })
    ).json();
    expect(
      (await h.call(owner, 'PATCH', `/coupons/${c.id}`, { value: 150 }))
        .statusCode,
    ).toBe(400);
    expect(
      (await h.call(owner, 'PATCH', `/coupons/${c.id}`, { code: 'NEWCODE' }))
        .statusCode,
    ).toBe(400);
    expect(
      (await h.call(owner, 'PATCH', `/coupons/${c.id}`, { type: 'FIXED' }))
        .statusCode,
    ).toBe(400);
  });

  it("keeps codes unique per store, and lets stores reuse each other's", async () => {
    const c = code();
    expect(
      (await create({ code: c, type: 'FIXED', value: 500 })).statusCode,
    ).toBe(201);
    expect(
      (await create({ code: c.toLowerCase(), type: 'FIXED', value: 500 }))
        .statusCode,
    ).toBe(409);
    expect(
      (await create({ code: c, type: 'FIXED', value: 500 }, ownerB)).statusCode,
    ).toBe(201);
  });

  it('is managed by owner and admin, read by staff, and isolated by store', async () => {
    const c = (
      await create({ code: code(), type: 'PERCENT', value: 5 })
    ).json();
    expect(
      (await create({ code: code(), type: 'PERCENT', value: 5 }, staff))
        .statusCode,
    ).toBe(403);
    expect(
      (await h.call(staff, 'PATCH', `/coupons/${c.id}`, { isActive: false }))
        .statusCode,
    ).toBe(403);
    expect((await h.call(staff, 'DELETE', `/coupons/${c.id}`)).statusCode).toBe(
      403,
    );
    expect((await h.call(staff, 'GET', '/coupons')).statusCode).toBe(200);
    expect((await h.call(ownerB, 'GET', `/coupons/${c.id}`)).statusCode).toBe(
      404,
    );
    expect(
      (await h.call(ownerB, 'PATCH', `/coupons/${c.id}`, { isActive: false }))
        .statusCode,
    ).toBe(404);
    expect(
      (await h.call(ownerB, 'DELETE', `/coupons/${c.id}`)).statusCode,
    ).toBe(404);
    expect((await h.anonymous('GET', '/coupons')).statusCode).toBe(401);
  });

  it('deletes an unused coupon but keeps one that orders used', async () => {
    const unused = (
      await create({ code: code(), type: 'PERCENT', value: 5 })
    ).json();
    expect(
      (await h.call(owner, 'DELETE', `/coupons/${unused.id}`)).statusCode,
    ).toBe(204);
    expect(
      (await h.call(owner, 'GET', `/coupons/${unused.id}`)).statusCode,
    ).toBe(404);
    const used = (
      await create({ code: code(), type: 'PERCENT', value: 5 })
    ).json();
    const p = await product(1000);
    expect((await order(p.variants[0]!.id, 1, used.code)).statusCode).toBe(201);
    expect(
      (await h.call(owner, 'DELETE', `/coupons/${used.id}`)).statusCode,
    ).toBe(409);
  });
});

describe('applying a coupon', () => {
  it('takes a percentage off, rounding down, and records it on the order', async () => {
    const c = (
      await create({ code: code(), type: 'PERCENT', value: 10 })
    ).json();
    const p = await product(3_333);
    const response = await order(p.variants[0]!.id, 3, c.code.toLowerCase());
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({
      subtotalCents: 9_999,
      discountCents: 999,
      totalCents: 9_000,
      couponCode: c.code,
    });
    expect(response.json().whatsapp.message).toContain(
      `Desconto (${c.code}): -R$ 9,99`,
    );
    expect(response.json().whatsapp.message).toContain('Total: R$ 90,00');
    const stored = (
      await h.call(owner, 'GET', `/orders?q=${response.json().number}`)
    ).json().items[0];
    expect(stored).toMatchObject({
      subtotalCents: 9_999,
      discountCents: 999,
      totalCents: 9_000,
    });
    const detail = (await h.call(owner, 'GET', `/orders/${stored.id}`)).json();
    expect(detail.couponCode).toBe(c.code);
  });

  it('takes a fixed amount off but never more than the subtotal', async () => {
    const c = (
      await create({ code: code(), type: 'FIXED', value: 5_000 })
    ).json();
    const big = await product(20_000);
    expect((await order(big.variants[0]!.id, 1, c.code)).json()).toMatchObject({
      discountCents: 5_000,
      totalCents: 15_000,
    });
    const small = await product(1_200);
    expect(
      (await order(small.variants[0]!.id, 1, c.code)).json(),
    ).toMatchObject({ discountCents: 1_200, totalCents: 0 });
  });

  it('counts uses and stops at the limit, even with simultaneous orders', async () => {
    const c = (
      await create({ code: code(), type: 'PERCENT', value: 10, maxUses: 3 })
    ).json();
    const p = await product(1_000);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => order(p.variants[0]!.id, 1, c.code)),
    );
    expect(results.filter((r) => r.statusCode === 201)).toHaveLength(3);
    expect(results.filter((r) => r.statusCode === 400)).toHaveLength(5);
    const after = (await h.call(owner, 'GET', `/coupons/${c.id}`)).json();
    expect(after.usedCount).toBe(3);
    // Failed attempts leave no order behind.
    const ordersWithIt = (
      await h.pool.query(
        'SELECT count(*)::int AS n FROM orders WHERE coupon_id = $1',
        [c.id],
      )
    ).rows[0].n;
    expect(ordersWithIt).toBe(3);
  });

  it('gives the use back when the order is cancelled, once', async () => {
    const c = (
      await create({ code: code(), type: 'PERCENT', value: 10, maxUses: 1 })
    ).json();
    const p = await product(1_000);
    const first = (await order(p.variants[0]!.id, 1, c.code)).json();
    expect((await order(p.variants[0]!.id, 1, c.code)).statusCode).toBe(400);
    const id = (await h.call(owner, 'GET', `/orders?q=${first.number}`)).json()
      .items[0].id;
    expect(
      (
        await h.call(owner, 'POST', `/orders/${id}/status`, {
          status: 'CANCELLED',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await h.call(owner, 'POST', `/orders/${id}/status`, {
          status: 'CANCELLED',
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await h.call(owner, 'GET', `/coupons/${c.id}`)).json().usedCount,
    ).toBe(0);
    expect((await order(p.variants[0]!.id, 1, c.code)).statusCode).toBe(201);
  });

  it('refuses unknown, inactive, expired and foreign coupons with one message', async () => {
    const p = await product(1_000);
    const v = p.variants[0]!.id;
    const inactive = (
      await create({
        code: code(),
        type: 'PERCENT',
        value: 10,
        isActive: false,
      })
    ).json();
    const expiring = (
      await create({
        code: code(),
        type: 'PERCENT',
        value: 10,
        expiresAt: future(),
      })
    ).json();
    await h.pool.query(
      "UPDATE coupons SET expires_at = now() - interval '1 minute' WHERE id = $1",
      [expiring.id],
    );
    const foreign = (
      await create({ code: code(), type: 'PERCENT', value: 10 }, ownerB)
    ).json();
    const messages = new Set<string>();
    for (const c of ['NOPE1234', inactive.code, expiring.code, foreign.code]) {
      const response = await order(v, 1, c);
      expect(response.statusCode, c).toBe(400);
      messages.add(response.json().message);
      expect((await quote(v, 1, c)).statusCode, c).toBe(400);
    }
    expect([...messages]).toEqual(['This coupon is not valid']);
    expect(
      (await h.call(ownerB, 'GET', `/coupons/${foreign.id}`)).json().usedCount,
    ).toBe(0);
  });

  it('cannot lower the limit below the uses already made', async () => {
    const c = (
      await create({ code: code(), type: 'PERCENT', value: 10, maxUses: 5 })
    ).json();
    const p = await product(1_000);
    await order(p.variants[0]!.id, 1, c.code);
    await order(p.variants[0]!.id, 1, c.code);
    expect(
      (await h.call(owner, 'PATCH', `/coupons/${c.id}`, { maxUses: 1 }))
        .statusCode,
    ).toBe(409);
    expect(
      (await h.call(owner, 'PATCH', `/coupons/${c.id}`, { maxUses: 2 }))
        .statusCode,
    ).toBe(200);
    expect((await order(p.variants[0]!.id, 1, c.code)).statusCode).toBe(400);
  });
});

describe('pricing the bag', () => {
  it('shows the total with the coupon without using it up', async () => {
    const c = (
      await create({ code: code(), type: 'PERCENT', value: 20, maxUses: 1 })
    ).json();
    const p = await product(2_500);
    for (let i = 0; i < 3; i++) {
      const response = await quote(p.variants[0]!.id, 2, c.code);
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        subtotalCents: 5_000,
        discountCents: 1_000,
        totalCents: 4_000,
        couponCode: c.code,
      });
    }
    expect(
      (await h.call(owner, 'GET', `/coupons/${c.id}`)).json().usedCount,
    ).toBe(0);
    expect((await quote(p.variants[0]!.id, 2)).json()).toMatchObject({
      discountCents: 0,
      totalCents: 5_000,
      couponCode: null,
    });
  });

  it('applies the same checks as an order and answers 404 for an unknown store', async () => {
    const p = await product(1_000, 1);
    expect((await quote(p.variants[0]!.id, 5)).statusCode).toBe(409);
    expect(
      (await quote('11111111-1111-4111-8111-111111111111', 1)).statusCode,
    ).toBe(400);
    const response = await h.anonymous(
      'POST',
      '/public/stores/nope-nope/orders/quote',
      {
        items: [{ variantId: p.variants[0]!.id, quantity: 1 }],
      },
    );
    expect(response.statusCode).toBe(404);
  });
});
