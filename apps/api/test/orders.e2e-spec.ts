import { type Actor, Harness } from './helpers/harness.js';
import { seedProduct, storeSlug } from './helpers/catalog.js';

let h: Harness;
let storeId: string;
let slug: string;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;

beforeAll(async () => {
  h = await Harness.start();
  storeId = await h.createStore('orders-a');
  const storeB = await h.createStore('orders-b');
  slug = await storeSlug(h, storeId);
  owner = await h.createActor(storeId, 'OWNER');
  staff = await h.createActor(storeId, 'STAFF');
  ownerB = await h.createActor(storeB, 'OWNER');
  await h.call(owner, 'PATCH', '/settings', {
    whatsappNumber: '5511999998888',
  });
});
afterAll(() => h.stop());

const customer = { customerName: 'Maria Silva', customerPhone: '11988887777' };
const place = (
  items: unknown[],
  extra: Record<string, unknown> = {},
  store = slug,
) =>
  h.anonymous('POST', `/public/stores/${store}/orders`, {
    ...customer,
    items,
    ...extra,
  });
const status = (id: string, to: string, actor = owner, note?: string) =>
  h.call(actor, 'POST', `/orders/${id}/status`, { status: to, note });
const stockOf = async (productId: string, variantId: string) =>
  (await h.call(owner, 'GET', `/catalog/products/${productId}/variants`))
    .json()
    .find((v: { id: string }) => v.id === variantId).stockQuantity as number;
const simple = (name: string, stock: number, priceCents = 2_500) =>
  seedProduct(h, owner, { name, stock, priceCents });
const orderId = async (number: number, actor = owner) =>
  (await h.call(actor, 'GET', `/orders?q=${number}`)).json().items[0]
    .id as string;

describe('placing an order', () => {
  it('prices the items from the catalog and returns the WhatsApp message', async () => {
    const shirt = await seedProduct(h, owner, {
      name: 'Camiseta',
      priceCents: 5_000,
      groups: [{ name: 'Tamanho', values: ['P', 'M'] }],
      variants: [
        { options: { Tamanho: 'P' }, stock: 5 },
        { options: { Tamanho: 'M' }, stock: 5, priceOverrideCents: 5_500 },
      ],
    });
    const response = await place(
      [
        { variantId: shirt.variants[0]!.id, quantity: 2 },
        { variantId: shirt.variants[1]!.id, quantity: 1 },
      ],
      { notes: 'Entregar à tarde' },
    );
    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body).toMatchObject({
      status: 'NEW',
      subtotalCents: 15_500,
      discountCents: 0,
      totalCents: 15_500,
    });
    expect(body.items).toHaveLength(2);
    const small = body.items.find(
      (i: { options: { value: string }[] }) => i.options[0]!.value === 'P',
    );
    expect(small).toMatchObject({
      productName: 'Camiseta',
      quantity: 2,
      unitPriceCents: 5_000,
      totalCents: 10_000,
      options: [{ groupName: 'Tamanho', value: 'P' }],
    });
    expect(body.whatsapp.number).toBe('5511999998888');
    expect(body.whatsapp.message).toContain(`pedido #${body.number}`);
    expect(body.whatsapp.message).toContain('2x Camiseta (Tamanho: P)');
    expect(body.whatsapp.message).toContain('Total: R$ 155,00');
    expect(body.whatsapp.message).toContain('Observação: Entregar à tarde');
    expect(body.whatsapp.url).toBe(
      `https://wa.me/5511999998888?text=${encodeURIComponent(body.whatsapp.message)}`,
    );
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('does not take stock before the order is confirmed', async () => {
    const product = await simple('No reserve', 3);
    expect(
      (await place([{ variantId: product.variants[0]!.id, quantity: 3 }]))
        .statusCode,
    ).toBe(201);
    expect(await stockOf(product.id, product.variants[0]!.id)).toBe(3);
  });

  it('merges repeated items into one line', async () => {
    const product = await simple('Merge', 10);
    const v = product.variants[0]!.id;
    const body = (
      await place([
        { variantId: v, quantity: 2 },
        { variantId: v, quantity: 3 },
      ])
    ).json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].quantity).toBe(5);
    expect(body.totalCents).toBe(12_500);
  });

  it('numbers orders per store, without gaps, even when placed at once', async () => {
    const store = await h.createStore('orders-numbers');
    const actor = await h.createActor(store, 'OWNER');
    const own = await storeSlug(h, store);
    const product = await seedProduct(h, actor, {
      name: 'Numbered',
      stock: 100,
    });
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        h.anonymous('POST', `/public/stores/${own}/orders`, {
          ...customer,
          items: [{ variantId: product.variants[0]!.id, quantity: 1 }],
        }),
      ),
    );
    expect(results.every((r) => r.statusCode === 201)).toBe(true);
    const numbers = results
      .map((r) => r.json().number)
      .sort((a: number, b: number) => a - b);
    expect(numbers).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    const other = await place([
      {
        variantId: (await simple('Other store counter', 1)).variants[0]!.id,
        quantity: 1,
      },
    ]);
    expect(other.statusCode).toBe(201);
  });

  it('keeps the price it had, whatever happens to the product later', async () => {
    const product = await simple('Price memory', 5, 1_000);
    const placed = (
      await place([{ variantId: product.variants[0]!.id, quantity: 2 }])
    ).json();
    await h.call(owner, 'PATCH', `/catalog/products/${product.id}`, {
      priceCents: 9_999,
      name: 'Renamed',
    });
    const stored = (
      await h.call(owner, 'GET', `/orders/${await orderId(placed.number)}`)
    ).json();
    expect(stored.items[0]).toMatchObject({
      productName: 'Price memory',
      unitPriceCents: 1_000,
      totalCents: 2_000,
    });
    expect(stored.totalCents).toBe(2_000);
  });

  it('refuses items that cannot be sold', async () => {
    const draft = await seedProduct(h, owner, {
      name: 'Draft item',
      stock: 5,
      publish: false,
    });
    const hidden = await simple('Hidden item', 5);
    await h.call(owner, 'PATCH', `/catalog/products/${hidden.id}/status`, {
      status: 'HIDDEN',
    });
    const onRequest = await seedProduct(h, owner, {
      name: 'On request',
      stock: 5,
      priceCents: null,
    });
    const inactive = await simple('Inactive variant', 5);
    await h.call(
      owner,
      'PATCH',
      `/catalog/products/${inactive.id}/variants/${inactive.variants[0]!.id}`,
      { isActive: false },
    );
    const foreign = await seedProduct(h, ownerB, { name: 'Foreign', stock: 5 });
    const scarce = await simple('Scarce', 2);

    for (const [item, expected] of [
      [draft.variants[0]!.id, 400],
      [hidden.variants[0]!.id, 400],
      [inactive.variants[0]!.id, 400],
      [foreign.variants[0]!.id, 400],
      ['11111111-1111-4111-8111-111111111111', 400],
      [onRequest.variants[0]!.id, 409],
    ] as const) {
      expect(
        (await place([{ variantId: item, quantity: 1 }])).statusCode,
        item,
      ).toBe(expected);
    }
    const tooMany = await place([
      { variantId: scarce.variants[0]!.id, quantity: 3 },
    ]);
    expect(tooMany.statusCode).toBe(409);
    expect(tooMany.json().message).toContain('Only 2 unit(s)');
  });

  it('validates the customer and the items, and ignores prices sent by the client', async () => {
    const product = await simple('Validation', 5);
    const v = product.variants[0]!.id;
    const item = { variantId: v, quantity: 1 };
    for (const body of [
      { ...customer, items: [] },
      { ...customer, items: [{ variantId: v, quantity: 0 }] },
      { ...customer, items: [{ variantId: v, quantity: 1000 }] },
      { ...customer, items: [{ variantId: v, quantity: 1.5 }] },
      { ...customer, items: [{ variantId: 'x', quantity: 1 }] },
      { ...customer, items: [{ ...item, unitPriceCents: 1 }] },
      { ...customer, items: [item], totalCents: 1 },
      { ...customer, customerName: 'A', items: [item] },
      { ...customer, customerPhone: '(11) 98888-7777', items: [item] },
      { ...customer, customerPhone: '123', items: [item] },
      { ...customer, notes: 'x'.repeat(501), items: [item] },
      { ...customer, items: Array.from({ length: 51 }, () => item) },
      { items: [item] },
    ]) {
      const response = await h.anonymous(
        'POST',
        `/public/stores/${slug}/orders`,
        body,
      );
      expect(response.statusCode, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
    expect(
      (
        await h.anonymous('POST', `/public/stores/${slug}/orders`, {
          ...customer,
          customerName: '  Ana  ',
          items: [item],
        })
      ).json().customerName,
    ).toBe('Ana');
  });

  it('answers 404 for a store that is unknown or not active', async () => {
    const store = await h.createStore('orders-off');
    const own = await storeSlug(h, store);
    const actor = await h.createActor(store, 'OWNER');
    const product = await seedProduct(h, actor, { name: 'Off item', stock: 3 });
    const item = [{ variantId: product.variants[0]!.id, quantity: 1 }];
    expect((await place(item, {}, 'no-such-store')).statusCode).toBe(404);
    await h.pool.query("UPDATE stores SET status = 'SUSPENDED' WHERE id = $1", [
      store,
    ]);
    expect((await place(item, {}, own)).statusCode).toBe(404);
  });

  it('cannot be placed with an item from another store, even by id', async () => {
    const foreign = await seedProduct(h, ownerB, { name: 'Cross', stock: 5 });
    const response = await place([
      { variantId: foreign.variants[0]!.id, quantity: 1 },
    ]);
    expect(response.statusCode).toBe(400);
    const theirs = (
      await h.call(ownerB, 'GET', `/catalog/products/${foreign.id}/variants`)
    ).json();
    expect(theirs[0].stockQuantity).toBe(5);
  });
});

describe('the order lifecycle', () => {
  async function newOrder(name: string, stock: number, quantity: number) {
    const product = await simple(name, stock);
    const placed = (
      await place([{ variantId: product.variants[0]!.id, quantity }])
    ).json();
    return {
      product,
      variantId: product.variants[0]!.id,
      id: await orderId(placed.number),
      number: placed.number as number,
    };
  }

  it('walks the whole line, recording who changed what and when', async () => {
    const order = await newOrder('Full line', 5, 2);
    for (const step of ['CONFIRMED', 'PREPARING', 'DISPATCHED', 'COMPLETED']) {
      const response = await status(
        order.id,
        step,
        step === 'PREPARING' ? staff : owner,
        `to ${step}`,
      );
      expect(response.statusCode, step).toBe(200);
      expect(response.json().status).toBe(step);
    }
    const { history } = (
      await h.call(owner, 'GET', `/orders/${order.id}`)
    ).json();
    expect(history.map((e: { toStatus: string }) => e.toStatus)).toEqual([
      'NEW',
      'CONFIRMED',
      'PREPARING',
      'DISPATCHED',
      'COMPLETED',
    ]);
    expect(history[0]).toMatchObject({ fromStatus: null, changedBy: null });
    expect(history[2]).toMatchObject({
      fromStatus: 'CONFIRMED',
      toStatus: 'PREPARING',
      changedBy: { id: staff.id },
      note: 'to PREPARING',
    });
    expect(
      history.every(
        (e: { createdAt: string }) => !Number.isNaN(Date.parse(e.createdAt)),
      ),
    ).toBe(true);
    expect(await stockOf(order.product.id, order.variantId)).toBe(3);
  });

  it('takes stock when confirmed and records it in the stock history', async () => {
    const order = await newOrder('Takes stock', 5, 2);
    await status(order.id, 'CONFIRMED');
    expect(await stockOf(order.product.id, order.variantId)).toBe(3);
    const movements = (
      await h.call(
        owner,
        'GET',
        `/catalog/stock-movements?variantId=${order.variantId}`,
      )
    ).json();
    expect(movements.items[0]).toMatchObject({
      type: 'OUT',
      quantityDelta: -2,
      reason: `Pedido #${order.number}`,
    });
  });

  it('gives stock back when a confirmed order is cancelled, once', async () => {
    const order = await newOrder('Gives back', 5, 4);
    await status(order.id, 'CONFIRMED');
    expect(await stockOf(order.product.id, order.variantId)).toBe(1);
    expect((await status(order.id, 'CANCELLED')).statusCode).toBe(200);
    expect(await stockOf(order.product.id, order.variantId)).toBe(5);
    expect((await status(order.id, 'CANCELLED')).statusCode).toBe(409);
    expect(await stockOf(order.product.id, order.variantId)).toBe(5);
    const types = (
      await h.call(
        owner,
        'GET',
        `/catalog/stock-movements?variantId=${order.variantId}`,
      )
    )
      .json()
      .items.map((m: { type: string }) => m.type);
    expect(types).toEqual(['RETURN', 'OUT', 'IN']);
  });

  it('cancels an unconfirmed order without touching stock', async () => {
    const order = await newOrder('No stock move', 5, 2);
    expect((await status(order.id, 'CANCELLED')).statusCode).toBe(200);
    expect(await stockOf(order.product.id, order.variantId)).toBe(5);
  });

  it('returns stock when cancelled after dispatch too', async () => {
    const order = await newOrder('Late cancel', 5, 1);
    for (const step of ['CONFIRMED', 'PREPARING', 'DISPATCHED', 'CANCELLED']) {
      expect((await status(order.id, step)).statusCode, step).toBe(200);
    }
    expect(await stockOf(order.product.id, order.variantId)).toBe(5);
  });

  it('refuses invalid moves and leaves final orders alone', async () => {
    const order = await newOrder('Transitions', 5, 1);
    for (const to of ['PREPARING', 'DISPATCHED', 'COMPLETED', 'NEW']) {
      expect((await status(order.id, to)).statusCode, `NEW to ${to}`).toBe(409);
    }
    await status(order.id, 'CONFIRMED');
    expect((await status(order.id, 'NEW')).statusCode).toBe(409);
    expect((await status(order.id, 'CONFIRMED')).statusCode).toBe(409);
    expect((await status(order.id, 'COMPLETED')).statusCode).toBe(409);
    await status(order.id, 'CANCELLED');
    for (const to of ['CONFIRMED', 'COMPLETED', 'CANCELLED']) {
      expect(
        (await status(order.id, to)).statusCode,
        `CANCELLED to ${to}`,
      ).toBe(409);
    }
    expect((await status(order.id, 'BOGUS')).statusCode).toBe(400);
    expect(
      (await h.call(owner, 'POST', `/orders/${order.id}/status`, {}))
        .statusCode,
    ).toBe(400);
  });

  it('keeps the variant of an order from being deleted', async () => {
    const product = await simple('Ordered variant', 5);
    const v = product.variants[0]!.id;
    await place([{ variantId: v, quantity: 1 }]);
    const response = await h.call(
      owner,
      'DELETE',
      `/catalog/products/${product.id}/variants/${v}`,
    );
    expect(response.statusCode).toBe(409);
  });

  it('refuses to confirm without stock and changes nothing, not even for other items', async () => {
    const plenty = await simple('Plenty', 10);
    const scarce = await simple('Gone', 5);
    const placed = (
      await place([
        { variantId: plenty.variants[0]!.id, quantity: 2 },
        { variantId: scarce.variants[0]!.id, quantity: 5 },
      ])
    ).json();
    const id = await orderId(placed.number);
    // The shop sells the scarce item elsewhere before confirming.
    await h.call(
      owner,
      'POST',
      `/catalog/products/${scarce.id}/variants/${scarce.variants[0]!.id}/stock-movements`,
      { type: 'OUT', quantity: 4 },
    );
    const response = await status(id, 'CONFIRMED');
    expect(response.statusCode).toBe(409);
    expect(response.json().message).toBe('Insufficient stock');
    expect((await h.call(owner, 'GET', `/orders/${id}`)).json().status).toBe(
      'NEW',
    );
    expect(await stockOf(plenty.id, plenty.variants[0]!.id)).toBe(10);
    expect(await stockOf(scarce.id, scarce.variants[0]!.id)).toBe(1);
    expect(
      (await h.call(owner, 'GET', `/orders/${id}`)).json().history,
    ).toHaveLength(1);
  });

  it('never sells the last unit twice when two orders are confirmed at once', async () => {
    const product = await simple('Last unit', 1);
    const v = product.variants[0]!.id;
    const ids = await Promise.all(
      [1, 2, 3, 4].map(async () =>
        orderId((await place([{ variantId: v, quantity: 1 }])).json().number),
      ),
    );
    const results = await Promise.all(ids.map((id) => status(id, 'CONFIRMED')));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(results.filter((r) => r.statusCode === 409)).toHaveLength(3);
    expect(await stockOf(product.id, v)).toBe(0);
  });

  it('survives a double click: two confirmations take stock once', async () => {
    const order = await newOrder('Double click', 10, 3);
    const results = await Promise.all([
      status(order.id, 'CONFIRMED'),
      status(order.id, 'CONFIRMED'),
    ]);
    expect(results.map((r) => r.statusCode).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    expect(await stockOf(order.product.id, order.variantId)).toBe(7);
  });
});

describe('panel access', () => {
  it('lets staff work orders and keeps strangers out', async () => {
    const product = await simple('Access', 5);
    const placed = (
      await place([{ variantId: product.variants[0]!.id, quantity: 1 }])
    ).json();
    const id = await orderId(placed.number, staff);
    expect((await status(id, 'CONFIRMED', staff)).statusCode).toBe(200);
    expect((await h.anonymous('GET', '/orders')).statusCode).toBe(401);
    expect((await h.call(ownerB, 'GET', `/orders/${id}`)).statusCode).toBe(404);
    expect((await status(id, 'CANCELLED', ownerB)).statusCode).toBe(404);
    expect(
      (await h.call(ownerB, 'GET', `/orders/${id}`, undefined, storeId))
        .statusCode,
    ).toBe(403);
    expect((await h.call(owner, 'GET', '/orders/not-a-uuid')).statusCode).toBe(
      400,
    );
  });

  it('lists only this store, filtered, newest first', async () => {
    const store = await h.createStore('orders-list');
    const actor = await h.createActor(store, 'OWNER');
    const own = await storeSlug(h, store);
    const product = await seedProduct(h, actor, { name: 'Listed', stock: 50 });
    const v = product.variants[0]!.id;
    const make = (name: string) =>
      h.anonymous('POST', `/public/stores/${own}/orders`, {
        customerName: name,
        customerPhone: '11988887777',
        items: [{ variantId: v, quantity: 2 }],
      });
    const first = (await make('Ana Lima')).json();
    await make('Bruno Costa');
    const third = (await make('Carla Dias')).json();
    const firstId = (
      await h.call(actor, 'GET', `/orders?q=${first.number}`)
    ).json().items[0].id;
    await h.call(actor, 'POST', `/orders/${firstId}/status`, {
      status: 'CONFIRMED',
    });

    const all = (await h.call(actor, 'GET', '/orders')).json();
    expect(all.total).toBe(3);
    expect(all.items.map((o: { number: number }) => o.number)).toEqual([
      3, 2, 1,
    ]);
    expect(all.items[0]).toMatchObject({
      number: third.number,
      itemCount: 2,
      customerName: 'Carla Dias',
      totalCents: 2_000,
    });
    expect(
      (await h.call(actor, 'GET', '/orders?status=CONFIRMED')).json().total,
    ).toBe(1);
    expect((await h.call(actor, 'GET', '/orders?q=bruno')).json().total).toBe(
      1,
    );
    expect(
      (await h.call(actor, 'GET', '/orders?q=%232')).json().items[0]
        .customerName,
    ).toBe('Bruno Costa');
    expect((await h.call(actor, 'GET', '/orders?q=%25')).json().total).toBe(0);
    expect(
      (await h.call(actor, 'GET', '/orders?from=2999-01-01')).json().total,
    ).toBe(0);
    expect(
      (await h.call(actor, 'GET', '/orders?status=BOGUS')).statusCode,
    ).toBe(400);
    expect(
      (await h.call(actor, 'GET', '/orders?pageSize=2&page=2')).json().items,
    ).toHaveLength(1);
    expect((await h.call(ownerB, 'GET', '/orders?q=Ana')).json().total).toBe(0);
  });
});

describe('integrity in the database', () => {
  it('makes the history append-only for the application role', async () => {
    const product = await simple('Append only', 2);
    const placed = (
      await place([{ variantId: product.variants[0]!.id, quantity: 1 }])
    ).json();
    const id = await orderId(placed.number);
    const client = await h.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE baglu_app');
      await client.query(
        "SELECT set_config('app.current_store_id', $1, true)",
        [storeId],
      );
      await expect(
        client.query(
          "UPDATE order_status_history SET note = 'x' WHERE order_id = $1",
          [id],
        ),
      ).rejects.toThrow(/permission denied/);
      await client.query('ROLLBACK');
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE baglu_app');
      await client.query(
        "SELECT set_config('app.current_store_id', $1, true)",
        [storeId],
      );
      await expect(
        client.query('DELETE FROM order_status_history WHERE order_id = $1', [
          id,
        ]),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('hides orders of another store from the application role', async () => {
    const client = await h.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE baglu_app');
      await client.query(
        "SELECT set_config('app.current_store_id', $1, true)",
        [ownerB.storeId],
      );
      const { rows } = await client.query(
        'SELECT count(*)::int AS n FROM orders WHERE store_id = $1',
        [storeId],
      );
      expect(rows[0].n).toBe(0);
      const { rows: items } = await client.query(
        'SELECT count(*)::int AS n FROM order_items',
      );
      const { rows: mine } = await client.query(
        'SELECT count(*)::int AS n FROM order_items WHERE store_id = $1',
        [ownerB.storeId],
      );
      expect(items[0].n).toBe(mine[0].n);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('refuses a total that does not add up', async () => {
    const { rows } = await h.pool.query(
      'SELECT store_id, id FROM orders LIMIT 1',
    );
    await expect(
      h.pool.query(
        'UPDATE orders SET total_cents = total_cents + 1 WHERE id = $1',
        [rows[0].id],
      ),
    ).rejects.toThrow(/orders_amounts_check/);
  });
});

describe('the summary for the panel badge', () => {
  it('counts orders per status, only for the own store', async () => {
    const storeC = await h.createStore('orders-summary');
    const ownerC = await h.createActor(storeC, 'OWNER');
    const slugC = await storeSlug(h, storeC);
    const product = await seedProduct(h, ownerC, { name: 'Badge', stock: 20 });
    const empty = await h.call(ownerC, 'GET', '/orders/summary');
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toMatchObject({ new: 0, latestNewAt: null });
    expect(empty.json().byStatus).toMatchObject({ NEW: 0, CONFIRMED: 0 });

    const order = () =>
      place([{ variantId: product.variants[0]!.id, quantity: 1 }], {}, slugC);
    const first = (await order()).json();
    await order();
    await order();
    const idOf = await orderId(first.number, ownerC);
    await h.call(ownerC, 'POST', `/orders/${idOf}/status`, {
      status: 'CONFIRMED',
    });

    const summary = (await h.call(ownerC, 'GET', '/orders/summary')).json();
    expect(summary.new).toBe(2);
    expect(summary.byStatus).toMatchObject({ NEW: 2, CONFIRMED: 1 });
    expect(new Date(summary.latestNewAt).getTime()).toBeGreaterThan(0);
    // The other store's orders are not counted.
    expect((await h.call(ownerB, 'GET', '/orders/summary')).json().new).toBe(0);
  });

  it('is open to staff and closed to anonymous callers', async () => {
    expect((await h.call(staff, 'GET', '/orders/summary')).statusCode).toBe(
      200,
    );
    expect((await h.anonymous('GET', '/orders/summary')).statusCode).toBe(401);
  });
});
