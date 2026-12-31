import { randomUUID } from 'node:crypto';
import { type Actor, type PlatformActor, Harness } from './helpers/harness.js';
import { seedProduct, storeSlug } from './helpers/catalog.js';

let h: Harness;
let ops: PlatformActor;
let storeId: string;
let slug: string;
let owner: Actor;

beforeAll(async () => {
  h = await Harness.start();
  ops = await h.createPlatformAdmin('stores');
  storeId = await h.createStore('plat-store');
  slug = await storeSlug(h, storeId);
  owner = await h.createActor(storeId, 'OWNER');
});
afterAll(() => h.stop());

const logs = async (query: string) =>
  (
    await h.platform(
      ops,
      'GET',
      `/audit-logs?storeId=${storeId}&pageSize=100&${query}`,
    )
  ).json();

describe('access', () => {
  it('needs a platform session for every route', async () => {
    for (const [method, path] of [
      ['GET', '/stores'],
      ['GET', `/stores/${storeId}`],
      ['POST', `/stores/${storeId}/suspend`],
      ['PATCH', `/stores/${storeId}/plan`],
      ['GET', '/audit-logs'],
    ] as const) {
      const response = await h.app.inject({
        method,
        url: `/api/v1/platform${path}`,
        headers: { origin: 'http://localhost:3001' },
      });
      expect(response.statusCode, `${method} ${path}`).toBe(401);
    }
  });
});

describe('the store list', () => {
  it('lists stores with status and plan, filtered', async () => {
    const all = (await h.platform(ops, 'GET', '/stores?pageSize=100')).json();
    const mine = all.items.find((s: { id: string }) => s.id === storeId);
    expect(mine).toMatchObject({
      slug,
      status: 'ACTIVE',
      plan: 'STANDARD',
      storeType: 'PERFUME',
    });
    expect(all.total).toBeGreaterThanOrEqual(1);
    expect(
      (await h.platform(ops, 'GET', `/stores?q=${slug.slice(0, 12)}`))
        .json()
        .items.some((s: { id: string }) => s.id === storeId),
    ).toBe(true);
    expect(
      (await h.platform(ops, 'GET', '/stores?status=SUSPENDED&q=plat-store'))
        .json()
        .items.some((s: { id: string }) => s.id === storeId),
    ).toBe(false);
    expect((await h.platform(ops, 'GET', '/stores?q=%25')).json().total).toBe(
      0,
    );
    expect(
      (await h.platform(ops, 'GET', '/stores?status=NOPE')).statusCode,
    ).toBe(400);
    expect(
      (await h.platform(ops, 'GET', '/stores?pageSize=101')).statusCode,
    ).toBe(400);
  });

  it('shows one store with its health', async () => {
    await seedProduct(h, owner, { name: 'Healthy', stock: 5 });
    await seedProduct(h, owner, { name: 'Draft health', publish: false });
    const placed = await h.anonymous('POST', `/public/stores/${slug}/orders`, {
      customerName: 'Maria',
      customerPhone: '11988887777',
      items: [
        {
          variantId: (
            await h.pool.query(
              'SELECT id FROM product_variants WHERE store_id = $1 LIMIT 1',
              [storeId],
            )
          ).rows[0].id,
          quantity: 1,
        },
      ],
    });
    expect(placed.statusCode).toBe(201);
    const detail = (await h.platform(ops, 'GET', `/stores/${storeId}`)).json();
    expect(detail.health.orders).toMatchObject({
      total: 1,
      last30Days: 1,
      byStatus: { NEW: 1 },
    });
    expect(detail.health.products).toMatchObject({
      total: 2,
      active: 1,
      draft: 1,
      hidden: 0,
      held: 0,
    });
    expect(detail.health.storage).toEqual({ images: 0, bytes: 0 });
    expect(detail.health.errors.last24Hours).toBe(0);
    expect(
      (await h.platform(ops, 'GET', `/stores/${randomUUID()}`)).statusCode,
    ).toBe(404);
    expect(
      (await h.platform(ops, 'GET', '/stores/not-a-uuid')).statusCode,
    ).toBe(400);
  });

  it('counts uploaded image bytes', async () => {
    const product = await seedProduct(h, owner, {
      name: 'With image',
      stock: 1,
    });
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    );
    const boundary = '----x';
    const body = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\nContent-Type: image/png\r\n\r\n`,
      ),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const upload = await h.app.inject({
      method: 'POST',
      url: `/api/v1/catalog/products/${product.id}/images`,
      headers: {
        'x-store-id': storeId,
        origin: 'http://localhost:3001',
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      cookies: { baglu_at: owner.at },
      payload: body,
    });
    expect(upload.statusCode).toBe(201);
    const health = (await h.platform(ops, 'GET', `/stores/${storeId}`)).json()
      .health;
    expect(health.storage.images).toBeGreaterThanOrEqual(1);
    expect(health.storage.bytes).toBeGreaterThanOrEqual(png.length);
  });
});

describe('suspending and reactivating', () => {
  it('takes the store off the storefront and out of the panel, and brings it back', async () => {
    const own = await h.createStore('plat-susp');
    const actor = await h.createActor(own, 'OWNER');
    const own_slug = await storeSlug(h, own);
    const product = await seedProduct(h, actor, { name: 'Visible', stock: 2 });
    expect(
      (await h.anonymous('GET', `/public/stores/${own_slug}`)).statusCode,
    ).toBe(200);

    expect(
      (
        await h.platform(ops, 'POST', `/stores/${own}/suspend`, {
          reason: 'ab',
        })
      ).statusCode,
    ).toBe(400);
    const suspended = await h.platform(ops, 'POST', `/stores/${own}/suspend`, {
      reason: 'Chargeback dispute',
    });
    expect(suspended.statusCode).toBe(200);
    expect(suspended.json().status).toBe('SUSPENDED');
    expect(
      (await h.anonymous('GET', `/public/stores/${own_slug}`)).statusCode,
    ).toBe(404);
    expect(
      (
        await h.anonymous(
          'GET',
          `/public/stores/${own_slug}/products/${product.slug}`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await h.anonymous('POST', `/public/stores/${own_slug}/orders`, {
          customerName: 'Maria',
          customerPhone: '11988887777',
          items: [{ variantId: product.variants[0]!.id, quantity: 1 }],
        })
      ).statusCode,
    ).toBe(404);
    expect((await h.call(actor, 'GET', '/catalog/products')).statusCode).toBe(
      403,
    );
    expect(
      (
        await h.platform(ops, 'POST', `/stores/${own}/suspend`, {
          reason: 'again please',
        })
      ).statusCode,
    ).toBe(409);

    expect(
      (
        await h.platform(ops, 'POST', `/stores/${own}/reactivate`, {
          reason: 'Resolved',
        })
      ).json().status,
    ).toBe('ACTIVE');
    expect(
      (await h.anonymous('GET', `/public/stores/${own_slug}`)).statusCode,
    ).toBe(200);
    expect((await h.call(actor, 'GET', '/catalog/products')).statusCode).toBe(
      200,
    );
    expect(
      (
        await h.platform(ops, 'POST', `/stores/${own}/reactivate`, {
          reason: 'Resolved again',
        })
      ).statusCode,
    ).toBe(409);
  });

  it('records who, when and why', async () => {
    const trail = (await logs('action=platform.store.*')).items;
    expect(trail.length).toBeGreaterThanOrEqual(0);
    const own = await h.createStore('plat-susp-log');
    await h.platform(ops, 'POST', `/stores/${own}/suspend`, {
      reason: 'Policy violation',
    });
    const entries = (
      await h.platform(ops, 'GET', `/audit-logs?storeId=${own}`)
    ).json().items;
    expect(entries[0]).toMatchObject({
      action: 'platform.store.suspend',
      actorType: 'PLATFORM_ADMIN',
      actorId: ops.id,
      actorLabel: ops.email,
      storeId: own,
      targetType: 'store',
      metadata: { reason: 'Policy violation', from: 'ACTIVE' },
    });
    expect(Date.parse(entries[0].occurredAt)).not.toBeNaN();
  });

  it('changes the plan', async () => {
    expect(
      (
        await h.platform(ops, 'PATCH', `/stores/${storeId}/plan`, {
          plan: ' pro ',
        })
      ).json().plan,
    ).toBe('PRO');
    expect(
      (
        await h.platform(ops, 'PATCH', `/stores/${storeId}/plan`, {
          plan: 'bad plan!',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await h.platform(ops, 'GET', '/stores?plan=PRO'))
        .json()
        .items.some((s: { id: string }) => s.id === storeId),
    ).toBe(true);
    const entry = (await logs('action=platform.store.plan')).items[0];
    expect(entry.metadata).toEqual({ from: 'STANDARD', to: 'PRO' });
  });
});

describe('moderation', () => {
  it('takes a product down for good until the platform releases it', async () => {
    const product = await seedProduct(h, owner, { name: 'Disputed', stock: 3 });
    expect(
      (
        await h.anonymous(
          'GET',
          `/public/stores/${slug}/products/${product.slug}`,
        )
      ).statusCode,
    ).toBe(200);
    const listed = (
      await h.platform(ops, 'GET', `/stores/${storeId}/products?q=Disputed`)
    ).json();
    expect(listed.items[0]).toMatchObject({
      id: product.id,
      status: 'ACTIVE',
      moderationHold: false,
    });

    expect(
      (
        await h.platform(
          ops,
          'POST',
          `/stores/${storeId}/products/${product.id}/take-down`,
          { reason: 'No' },
        )
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await h.platform(
          ops,
          'POST',
          `/stores/${storeId}/products/${product.id}/take-down`,
          { reason: 'Counterfeit goods' },
        )
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await h.anonymous(
          'GET',
          `/public/stores/${slug}/products/${product.slug}`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await h.platform(
          ops,
          'POST',
          `/stores/${storeId}/products/${product.id}/take-down`,
          { reason: 'Counterfeit goods' },
        )
      ).statusCode,
    ).toBe(409);

    const republish = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${product.id}/status`,
      { status: 'ACTIVE' },
    );
    expect(republish.statusCode).toBe(409);
    expect(republish.json().message).toContain('taken down by the platform');
    expect(
      (await h.call(owner, 'GET', `/catalog/products/${product.id}`)).json()
        .status,
    ).toBe('HIDDEN');

    expect(
      (
        await h.platform(
          ops,
          'POST',
          `/stores/${storeId}/products/${product.id}/release`,
          { reason: 'Documents verified' },
        )
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await h.anonymous(
          'GET',
          `/public/stores/${slug}/products/${product.slug}`,
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await h.call(owner, 'PATCH', `/catalog/products/${product.id}/status`, {
          status: 'ACTIVE',
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await h.anonymous(
          'GET',
          `/public/stores/${slug}/products/${product.slug}`,
        )
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await h.platform(
          ops,
          'POST',
          `/stores/${storeId}/products/${product.id}/release`,
          { reason: 'Documents verified' },
        )
      ).statusCode,
    ).toBe(409);

    const actions = (await logs('action=platform.product.*')).items.map(
      (e: { action: string }) => e.action,
    );
    expect(actions).toEqual([
      'platform.product.release',
      'platform.product.take_down',
    ]);
  });

  it("cannot reach another store's product through this store", async () => {
    const other = await h.createStore('plat-other');
    const actor = await h.createActor(other, 'OWNER');
    const theirs = await seedProduct(h, actor, { name: 'Theirs', stock: 1 });
    expect(
      (
        await h.platform(
          ops,
          'POST',
          `/stores/${storeId}/products/${theirs.id}/take-down`,
          { reason: 'Mixing stores' },
        )
      ).statusCode,
    ).toBe(404);
    expect(
      (await h.call(actor, 'GET', `/catalog/products/${theirs.id}`)).json()
        .status,
    ).toBe('ACTIVE');
  });
});

describe('impersonation', () => {
  const asPlatform = (
    admin: PlatformActor,
    path: string,
    store = storeId,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'GET',
    payload?: unknown,
  ) =>
    h.app.inject({
      method,
      url: `/api/v1${path}`,
      headers: { 'x-store-id': store, origin: 'http://localhost:3001' },
      cookies: { baglu_pt: admin.cookie },
      payload: payload as Record<string, unknown> | undefined,
    });

  it('needs a reason and a running impersonation', async () => {
    const fresh = await h.createPlatformAdmin('imp-none');
    expect((await asPlatform(fresh, '/catalog/products')).statusCode).toBe(403);
    expect(
      (
        await h.platform(fresh, 'POST', `/stores/${storeId}/impersonations`, {
          reason: 'no',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await h.platform(fresh, 'POST', `/stores/${storeId}/impersonations`, {
          reason: 'Support ticket 123',
          minutes: 61,
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await h.platform(fresh, 'POST', `/stores/${storeId}/impersonations`, {
          reason: 'Support ticket 123',
          minutes: 4,
        })
      ).statusCode,
    ).toBe(400);
  });

  it('reads one store, only reads, and only while it runs', async () => {
    const admin = await h.createPlatformAdmin('imp-read');
    await seedProduct(h, owner, { name: 'Seen by support', stock: 1 });
    const started = await h.platform(
      admin,
      'POST',
      `/stores/${storeId}/impersonations`,
      { reason: 'Support ticket 123' },
    );
    expect(started.statusCode).toBe(201);
    expect(
      Date.parse(started.json().expiresAt) - Date.now(),
    ).toBeLessThanOrEqual(30 * 60_000);

    const read = await asPlatform(admin, '/catalog/products?pageSize=100');
    expect(read.statusCode).toBe(200);
    expect(
      read
        .json()
        .items.some((p: { name: string }) => p.name === 'Seen by support'),
    ).toBe(true);
    expect((await asPlatform(admin, '/orders')).statusCode).toBe(200);
    expect((await asPlatform(admin, '/settings')).statusCode).toBe(200);

    // Nothing can be changed, however it is asked.
    for (const [method, path, payload] of [
      ['POST', '/catalog/categories', { name: 'Nope' }],
      ['PATCH', '/settings', { description: 'Nope' }],
      ['DELETE', '/catalog/categories/' + randomUUID(), undefined],
      ['POST', '/coupons', { code: 'NOPE123', type: 'PERCENT', value: 5 }],
    ] as const) {
      expect(
        (await asPlatform(admin, path, storeId, method, payload)).statusCode,
        `${method} ${path}`,
      ).toBe(401);
    }
    expect(
      (
        await h.pool.query(
          "SELECT count(*)::int AS n FROM categories WHERE store_id = $1 AND name = 'Nope'",
          [storeId],
        )
      ).rows[0].n,
    ).toBe(0);

    // Another store is out of reach.
    const other = await h.createStore('imp-other');
    expect(
      (await asPlatform(admin, '/catalog/products', other)).statusCode,
    ).toBe(403);
    // A missing store header is a plain client error.
    expect(
      (
        await h.app.inject({
          method: 'GET',
          url: '/api/v1/catalog/products',
          cookies: { baglu_pt: admin.cookie },
        })
      ).statusCode,
    ).toBe(400);

    // Ending it closes the door.
    const id = started.json().id;
    expect(
      (await h.platform(admin, 'DELETE', `/impersonations/${id}`)).statusCode,
    ).toBe(204);
    expect((await asPlatform(admin, '/catalog/products')).statusCode).toBe(403);
    expect(
      (await h.platform(admin, 'DELETE', `/impersonations/${id}`)).statusCode,
    ).toBe(404);
  });

  it('expires on its own and belongs to the admin who opened it', async () => {
    const admin = await h.createPlatformAdmin('imp-exp');
    const stranger = await h.createPlatformAdmin('imp-other');
    const started = (
      await h.platform(admin, 'POST', `/stores/${storeId}/impersonations`, {
        reason: 'Support ticket 456',
        minutes: 5,
      })
    ).json();
    expect((await asPlatform(stranger, '/catalog/products')).statusCode).toBe(
      403,
    );
    expect(
      (await h.platform(stranger, 'DELETE', `/impersonations/${started.id}`))
        .statusCode,
    ).toBe(404);
    await h.pool.query(
      "UPDATE platform_impersonations SET expires_at = now() - interval '1 second' WHERE id = $1",
      [started.id],
    );
    expect((await asPlatform(admin, '/catalog/products')).statusCode).toBe(403);
  });

  it('works on a suspended store, and is on the audit trail', async () => {
    const admin = await h.createPlatformAdmin('imp-susp');
    const own = await h.createStore('imp-susp');
    await h.createActor(own, 'OWNER');
    await h.platform(admin, 'POST', `/stores/${own}/suspend`, {
      reason: 'Under investigation',
    });
    const started = await h.platform(
      admin,
      'POST',
      `/stores/${own}/impersonations`,
      { reason: 'Investigating the report' },
    );
    expect(started.statusCode).toBe(201);
    expect((await asPlatform(admin, '/catalog/products', own)).statusCode).toBe(
      200,
    );
    await h.platform(admin, 'DELETE', `/impersonations/${started.json().id}`);
    const entries = (
      await h.platform(
        admin,
        'GET',
        `/audit-logs?storeId=${own}&action=platform.impersonation.*`,
      )
    ).json().items;
    expect(entries.map((e: { action: string }) => e.action)).toEqual([
      'platform.impersonation.end',
      'platform.impersonation.start',
    ]);
    expect(entries[1].metadata).toMatchObject({
      reason: 'Investigating the report',
      minutes: 30,
    });
  });
});
