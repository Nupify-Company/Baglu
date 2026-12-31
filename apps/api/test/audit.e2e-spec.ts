import { type Actor, type PlatformActor, Harness } from './helpers/harness.js';
import { seedProduct } from './helpers/catalog.js';

let h: Harness;
let ops: PlatformActor;
let storeId: string;
let owner: Actor;
let admin: Actor;

beforeAll(async () => {
  h = await Harness.start();
  ops = await h.createPlatformAdmin('audit');
  storeId = await h.createStore('audit');
  owner = await h.createActor(storeId, 'OWNER');
  admin = await h.createActor(storeId, 'ADMIN');
});
afterAll(() => h.stop());

const trail = async (query = '') =>
  (
    await h.platform(
      ops,
      'GET',
      `/audit-logs?storeId=${storeId}&pageSize=100&${query}`,
    )
  ).json() as {
    items: {
      action: string;
      actorId: string;
      actorType: string;
      targetType: string | null;
      targetId: string | null;
      metadata: Record<string, unknown>;
      storeId: string;
    }[];
    total: number;
  };

describe('what is recorded', () => {
  it('records store actions with who, what, which store and facts, but no secrets', async () => {
    const coupon = (
      await h.call(owner, 'POST', '/coupons', {
        code: 'AUDIT10',
        type: 'PERCENT',
        value: 10,
      })
    ).json();
    await h.call(admin, 'PATCH', `/coupons/${coupon.id}`, { isActive: false });
    await h.call(owner, 'DELETE', `/coupons/${coupon.id}`);
    await h.call(owner, 'PATCH', '/settings', {
      description: 'private words',
      whatsappNumber: '5511999998888',
    });
    await h.call(owner, 'PUT', '/settings/hours', {
      days: Array.from({ length: 7 }, (_, day) => ({ day, closed: true })),
    });
    const product = await seedProduct(h, owner, { name: 'Audited', stock: 1 });
    await h.call(owner, 'DELETE', `/catalog/products/${product.id}`);

    const { items } = await trail();
    const actions = items.map((e) => e.action);
    for (const expected of [
      'coupon.create',
      'coupon.update',
      'coupon.delete',
      'settings.update',
      'settings.hours',
      'product.status',
      'product.delete',
    ]) {
      expect(actions, expected).toContain(expected);
    }
    const created = items.find((e) => e.action === 'coupon.create')!;
    expect(created).toMatchObject({
      actorType: 'STORE_USER',
      actorId: owner.id,
      storeId,
      targetType: 'coupon',
      metadata: { code: 'AUDIT10', type: 'PERCENT', value: 10 },
    });
    expect(items.find((e) => e.action === 'coupon.update')!.actorId).toBe(
      admin.id,
    );
    const settings = items.find((e) => e.action === 'settings.update')!;
    expect(settings.metadata).toEqual({
      fields: ['description', 'whatsappNumber'],
    });
    expect(JSON.stringify(items)).not.toContain('private words');
    expect(JSON.stringify(items)).not.toContain('5511999998888');
  });

  it('records member and order changes', async () => {
    const staff = await h.createActor(storeId, 'STAFF');
    await h.call(owner, 'PATCH', `/stores/current/members/${staff.id}`, {
      role: 'ADMIN',
    });
    await h.call(owner, 'DELETE', `/stores/current/members/${staff.id}`);
    const product = await seedProduct(h, owner, {
      name: 'Ordered audit',
      stock: 3,
    });
    const slug = (
      await h.pool.query('SELECT slug FROM stores WHERE id = $1', [storeId])
    ).rows[0].slug;
    const placed = (
      await h.anonymous('POST', `/public/stores/${slug}/orders`, {
        customerName: 'Maria Silva',
        customerPhone: '11988887777',
        items: [{ variantId: product.variants[0]!.id, quantity: 1 }],
      })
    ).json();
    const id = (await h.call(owner, 'GET', `/orders?q=${placed.number}`)).json()
      .items[0].id;
    await h.call(owner, 'POST', `/orders/${id}/status`, {
      status: 'CONFIRMED',
    });
    const { items } = await trail();
    const actions = items.map((e) => e.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'member.change_role',
        'member.remove',
        'order.status',
      ]),
    );
    const order = items.find((e) => e.action === 'order.status')!;
    expect(order.metadata).toMatchObject({ from: 'NEW', to: 'CONFIRMED' });
    // No customer data on the trail.
    expect(JSON.stringify(items)).not.toContain('Maria Silva');
    expect(JSON.stringify(items)).not.toContain('11988887777');
  });

  it('writes the record together with the change: a failed change leaves none', async () => {
    const before = (await trail('action=coupon.create')).total;
    expect(
      (
        await h.call(owner, 'POST', '/coupons', {
          code: 'AUDIT10',
          type: 'PERCENT',
          value: 10,
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await h.call(owner, 'POST', '/coupons', {
          code: 'AUDIT10',
          type: 'PERCENT',
          value: 10,
        })
      ).statusCode,
    ).toBe(409);
    expect((await trail('action=coupon.create')).total).toBe(before + 1);
  });
});

describe('who can read it', () => {
  it('is for the platform only', async () => {
    expect((await h.call(owner, 'GET', '/audit-logs')).statusCode).toBe(404);
    expect((await h.anonymous('GET', '/platform/audit-logs')).statusCode).toBe(
      401,
    );
    expect(
      (await h.platform({ cookie: owner.at }, 'GET', '/audit-logs')).statusCode,
    ).toBe(401);
  });

  it('is paginated, newest first, and filterable', async () => {
    const all = await trail();
    expect(all.total).toBeGreaterThan(3);
    const times = all.items.map((e) => e);
    expect(times).toEqual(all.items);
    const first = (
      await h.platform(
        ops,
        'GET',
        `/audit-logs?storeId=${storeId}&pageSize=2&page=1`,
      )
    ).json();
    const second = (
      await h.platform(
        ops,
        'GET',
        `/audit-logs?storeId=${storeId}&pageSize=2&page=2`,
      )
    ).json();
    expect(first.items).toHaveLength(2);
    expect(first.items[0].id).not.toBe(second.items[0].id);
    const dates = all.items.map((e) =>
      Date.parse((e as unknown as { occurredAt: string }).occurredAt),
    );
    expect(dates).toEqual([...dates].sort((a, b) => b - a));
    expect(
      (await trail('action=coupon.*')).items.every((e) =>
        e.action.startsWith('coupon.'),
      ),
    ).toBe(true);
    expect(
      (await trail('action=coupon.create')).items.every(
        (e) => e.action === 'coupon.create',
      ),
    ).toBe(true);
    expect(
      (await trail(`actorId=${admin.id}`)).items.every(
        (e) => e.actorId === admin.id,
      ),
    ).toBe(true);
    expect((await trail('from=2999-01-01')).total).toBe(0);
    for (const bad of [
      'storeId=x',
      'action=DROP TABLE',
      'pageSize=101',
      'from=yesterday',
      'actorId=1',
    ]) {
      expect(
        (await h.platform(ops, 'GET', `/audit-logs?${bad}`)).statusCode,
        bad,
      ).toBe(400);
    }
  });

  it('keeps stores apart: a store only ever writes its own records', async () => {
    const other = await h.createStore('audit-other');
    const client = await h.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE baglu_app');
      await client.query(
        "SELECT set_config('app.current_store_id', $1, true)",
        [other],
      );
      await expect(
        client.query(
          "INSERT INTO audit_logs (actor_type, store_id, action) VALUES ('STORE_USER', $1, 'forged')",
          [storeId],
        ),
      ).rejects.toThrow(/row-level security/);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});

describe('it cannot be changed', () => {
  it('refuses update, delete and truncate even to the table owner', async () => {
    const { rows } = await h.pool.query(
      'SELECT id FROM audit_logs WHERE store_id = $1 LIMIT 1',
      [storeId],
    );
    await expect(
      h.pool.query("UPDATE audit_logs SET action = 'x' WHERE id = $1", [
        rows[0].id,
      ]),
    ).rejects.toThrow(/append-only/);
    await expect(
      h.pool.query('DELETE FROM audit_logs WHERE id = $1', [rows[0].id]),
    ).rejects.toThrow(/append-only/);
    await expect(h.pool.query('TRUNCATE audit_logs')).rejects.toThrow(
      /append-only/,
    );
  });

  it('refuses them to the application role, and hides records from store users', async () => {
    const client = await h.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE baglu_app');
      await client.query(
        "SELECT set_config('app.current_store_id', $1, true)",
        [storeId],
      );
      await expect(
        client.query("UPDATE audit_logs SET action = 'x'"),
      ).rejects.toThrow(/permission denied/);
      await client.query('ROLLBACK');
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE baglu_app');
      await client.query(
        "SELECT set_config('app.current_store_id', $1, true)",
        [storeId],
      );
      const { rows } = await client.query(
        'SELECT count(*)::int AS n FROM audit_logs',
      );
      expect(rows[0].n).toBe(0);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
