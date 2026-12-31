import { randomUUID } from 'node:crypto';
import { type Actor, Harness, ORIGIN } from './helpers/harness.js';
import { seedProduct, storeSlug } from './helpers/catalog.js';

let h: Harness;
let a: Actor;
let b: Actor;
let slugA: string;

beforeAll(async () => {
  h = await Harness.start();
  a = await h.createActor(await h.createStore('sec-a'), 'OWNER');
  b = await h.createActor(await h.createStore('sec-b'), 'OWNER');
  slugA = await storeSlug(h, a.storeId);
});
afterAll(() => h.stop());

describe('response headers', () => {
  it('are set on every response, errors included', async () => {
    for (const response of [
      await h.anonymous('GET', '/health/live'),
      await h.anonymous('GET', `/public/stores/${slugA}`),
      await h.anonymous('GET', '/does-not-exist'),
      await h.call(a, 'GET', '/catalog/products'),
    ]) {
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['x-frame-options']).toBe('DENY');
      expect(response.headers['referrer-policy']).toBe('no-referrer');
      expect(response.headers['content-security-policy']).toContain(
        "default-src 'none'",
      );
      expect(response.headers['x-powered-by']).toBeUndefined();
    }
  });
});

describe('isolation between stores', () => {
  it('refuses a store the user does not belong to', async () => {
    for (const path of [
      '/catalog/products',
      '/orders',
      '/coupons',
      '/settings',
      '/stores/current/members',
    ]) {
      expect(
        (await h.call(a, 'GET', path, undefined, b.storeId)).statusCode,
        path,
      ).toBe(403);
    }
    expect(
      (await h.call(a, 'GET', '/catalog/products', undefined, randomUUID()))
        .statusCode,
    ).toBe(403);
    expect(
      (await h.call(a, 'GET', '/catalog/products', undefined, 'not-a-uuid'))
        .statusCode,
    ).toBe(400);
  });

  it("cannot read or change another store's rows by id, even inside its own store", async () => {
    const theirs = await seedProduct(h, b, { name: 'Theirs only', stock: 2 });
    const coupon = (
      await h.call(b, 'POST', '/coupons', {
        code: 'THEIRS10',
        type: 'PERCENT',
        value: 10,
      })
    ).json();
    const checks = [
      ['GET', `/catalog/products/${theirs.id}`],
      ['PATCH', `/catalog/products/${theirs.id}`, { name: 'Hijacked' }],
      ['PATCH', `/catalog/products/${theirs.id}/status`, { status: 'HIDDEN' }],
      ['DELETE', `/catalog/products/${theirs.id}`],
      ['PATCH', `/coupons/${coupon.id}`, { isActive: false }],
      ['DELETE', `/coupons/${coupon.id}`],
      ['GET', `/orders/${randomUUID()}`],
    ] as const;
    for (const [method, path, payload] of checks) {
      expect(
        (await h.call(a, method, path, payload)).statusCode,
        `${method} ${path}`,
      ).toBe(404);
    }
    expect(
      (await h.call(b, 'GET', `/catalog/products/${theirs.id}`)).json().name,
    ).toBe('Theirs only');
    const list = (
      await h.call(a, 'GET', '/catalog/products?pageSize=100')
    ).json();
    expect(list.items.some((p: { id: string }) => p.id === theirs.id)).toBe(
      false,
    );
  });

  it("cannot attach another store's rows to its own records", async () => {
    const theirs = await seedProduct(h, b, { name: 'Their stock', stock: 5 });
    const own = await seedProduct(h, a, { name: 'Own product', stock: 1 });
    const category = (
      await h.call(b, 'POST', '/catalog/categories', { name: 'Their category' })
    ).json();
    const attach = await h.call(a, 'PATCH', `/catalog/products/${own.id}`, {
      categoryIds: [category.id],
    });
    expect(attach.statusCode).toBeGreaterThanOrEqual(400);
    expect(attach.statusCode).toBeLessThan(500);
    const order = await h.anonymous('POST', `/public/stores/${slugA}/orders`, {
      customerName: 'Maria',
      customerPhone: '11988887777',
      items: [{ variantId: theirs.variants[0]!.id, quantity: 1 }],
    });
    expect(order.statusCode).toBeGreaterThanOrEqual(400);
    expect(order.statusCode).toBeLessThan(500);
    const stock = await h.pool.query(
      'SELECT 1 FROM inventory_movements WHERE variant_id = $1 AND type = $2',
      [theirs.variants[0]!.id, 'OUT'],
    );
    expect(stock.rowCount).toBe(0);
  });

  it('keeps the database itself closed: no store id, no rows', async () => {
    const client = await h.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE baglu_app');
      for (const table of [
        'products',
        'orders',
        'coupons',
        'store_members',
        'audit_logs',
        'product_images',
      ]) {
        const { rows } = await client.query(
          `SELECT count(*)::int AS n FROM ${table}`,
        );
        expect(rows[0].n, table).toBe(0);
      }
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('has row level security forced on every table that carries a store id', async () => {
    const { rows } = await h.pool.query(`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
      JOIN pg_attribute att ON att.attrelid = c.oid AND att.attname = 'store_id' AND NOT att.attisdropped
      WHERE c.relkind = 'r'
        -- Platform-operator tables are reached only through platform sessions.
        AND c.relname <> 'platform_impersonations'`);
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) {
      expect(row.relrowsecurity && row.relforcerowsecurity, row.relname).toBe(
        true,
      );
    }
  });

  it('keeps the application role from owning, bypassing or altering anything', async () => {
    const { rows } = await h.pool.query(
      "SELECT rolsuper, rolbypassrls, rolcreatedb, rolcreaterole FROM pg_roles WHERE rolname = 'baglu_app'",
    );
    expect(rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreatedb: false,
      rolcreaterole: false,
    });
    const owned = await h.pool.query(
      "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'baglu_app'",
    );
    expect(owned.rows[0].n).toBe(0);
  });
});

describe('access control', () => {
  it('denies by default: every panel route needs a login', async () => {
    for (const [method, path] of [
      ['GET', '/catalog/products'],
      ['POST', '/catalog/products'],
      ['GET', '/orders'],
      ['GET', '/coupons'],
      ['GET', '/settings'],
      ['GET', '/stores/current/members'],
      ['GET', '/auth/me'],
    ] as const) {
      const response = await h.app.inject({
        method,
        url: `/api/v1${path}`,
        headers: { 'x-store-id': a.storeId },
      });
      expect(response.statusCode, `${method} ${path}`).toBe(401);
    }
  });

  it('applies the role matrix', async () => {
    const staff = await h.createActor(a.storeId, 'STAFF');
    expect((await h.call(staff, 'GET', '/orders')).statusCode).toBe(200);
    expect(
      (
        await h.call(staff, 'POST', '/coupons', {
          code: 'STAFF10',
          type: 'PERCENT',
          value: 10,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await h.call(staff, 'PATCH', '/settings', { description: 'x' }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await h.call(staff, 'POST', '/stores/current/members', {
          email: 'x@example.com',
          role: 'ADMIN',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await h.call(staff, 'DELETE', `/stores/current/members/${a.id}`))
        .statusCode,
    ).toBe(403);
  });

  it('refuses a forged or tampered token', async () => {
    const [head, body, signature] = a.at.split('.');
    const forged = [
      `${head}.${Buffer.from('{"sub":"x"}').toString('base64url')}.${signature}`,
      `${head}.${body}.`,
      'garbage',
      '',
    ];
    for (const token of forged) {
      const response = await h.app.inject({
        method: 'GET',
        url: '/api/v1/catalog/products',
        headers: { 'x-store-id': a.storeId },
        cookies: { baglu_at: token },
      });
      expect(response.statusCode).toBe(401);
    }
  });

  it('rejects state changes from a foreign origin', async () => {
    const response = await h.app.inject({
      method: 'POST',
      url: '/api/v1/coupons',
      headers: { 'x-store-id': a.storeId, origin: 'https://evil.example' },
      cookies: { baglu_at: a.at },
      payload: { code: 'CSRF10', type: 'PERCENT', value: 10 },
    });
    expect(response.statusCode).toBe(403);
    expect(
      (await h.call(a, 'GET', '/coupons'))
        .json()
        .items?.some?.((c: { code: string }) => c.code === 'CSRF10') ?? false,
    ).toBe(false);
  });
});

describe('malicious input', () => {
  it('treats injection strings as plain data', async () => {
    const nasty = [
      "'; DROP TABLE products; --",
      "' OR '1'='1",
      '<script>alert(1)</script>',
      '${jndi:ldap://x}',
      '%00',
      '../../etc/passwd',
    ];
    for (const text of nasty) {
      const created = await h.call(a, 'POST', '/catalog/products', {
        name: text,
        slug: `inj-${randomUUID().slice(0, 8)}`,
        priceCents: 1000,
      });
      expect(created.statusCode, text).toBeLessThan(500);
      for (const query of [
        `q=${encodeURIComponent(text)}`,
        `sort=${encodeURIComponent(text)}`,
        `status=${encodeURIComponent(text)}`,
      ]) {
        expect(
          (await h.call(a, 'GET', `/catalog/products?${query}`)).statusCode,
          query,
        ).toBeLessThan(500);
        expect(
          (
            await h.anonymous(
              'GET',
              `/public/stores/${slugA}/products?${query}`,
            )
          ).statusCode,
          query,
        ).toBeLessThan(500);
      }
      expect(
        (await h.anonymous('GET', `/public/stores/${encodeURIComponent(text)}`))
          .statusCode,
      ).toBeLessThan(500);
    }
    expect(
      (await h.pool.query("SELECT to_regclass('public.products') AS t")).rows[0]
        .t,
    ).toBe('products');
  });

  it('rejects unknown fields, wrong types and oversized values instead of storing them', async () => {
    const bad = [
      { name: 'x', slug: 'mass-assign', priceCents: 100, storeId: b.storeId },
      {
        name: 'x',
        slug: 'mass-assign2',
        priceCents: 100,
        moderationHold: true,
      },
      { name: 'x', slug: 'mass-assign3', priceCents: '100' },
      { name: 'x'.repeat(5000), slug: 'long-name', priceCents: 100 },
      { name: { $ne: null }, slug: 'object-name', priceCents: 100 },
      { name: 'x', slug: 'neg', priceCents: -1 },
    ];
    for (const payload of bad) {
      expect(
        (await h.call(a, 'POST', '/catalog/products', payload)).statusCode,
        JSON.stringify(payload).slice(0, 60),
      ).toBe(400);
    }
    const count = await h.pool.query(
      "SELECT count(*)::int AS n FROM products WHERE slug LIKE 'mass-assign%' OR slug IN ('long-name','object-name','neg')",
    );
    expect(count.rows[0].n).toBe(0);
  });

  it('rejects an oversized body and malformed JSON without a server error', async () => {
    const huge = await h.app.inject({
      method: 'POST',
      url: '/api/v1/catalog/products',
      headers: {
        'x-store-id': a.storeId,
        origin: ORIGIN,
        'content-type': 'application/json',
      },
      cookies: { baglu_at: a.at },
      payload: JSON.stringify({ name: 'x'.repeat(2_000_000) }),
    });
    expect(huge.statusCode).toBe(413);
    const broken = await h.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{"email": ',
    });
    expect(broken.statusCode).toBe(400);
  });

  it('refuses a file that is not a real image, whatever its name and type say', async () => {
    const product = await seedProduct(h, a, {
      name: 'Upload target',
      stock: 1,
    });
    const boundary = '----sec';
    const upload = (name: string, type: string, data: Buffer) =>
      h.app.inject({
        method: 'POST',
        url: `/api/v1/catalog/products/${product.id}/images`,
        headers: {
          'x-store-id': a.storeId,
          origin: ORIGIN,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        cookies: { baglu_at: a.at },
        payload: Buffer.concat([
          Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`,
          ),
          data,
          Buffer.from(`\r\n--${boundary}--\r\n`),
        ]),
      });
    expect(
      (
        await upload(
          'shell.png',
          'image/png',
          Buffer.from('<?php system($_GET[0]); ?>'),
        )
      ).statusCode,
    ).toBe(415);
    expect(
      (
        await upload(
          'x.svg',
          'image/svg+xml',
          Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>',
          ),
        )
      ).statusCode,
    ).toBe(415);
    expect(
      (await upload('../../evil.png', 'image/png', Buffer.from('nope')))
        .statusCode,
    ).toBeGreaterThanOrEqual(400);
  });
});

describe('secrets in responses', () => {
  it('never returns hashes, tokens or secrets', async () => {
    const bodies = [
      (await h.call(a, 'GET', '/stores/current/members')).body,
      (await h.call(a, 'GET', '/auth/me')).body,
      (await h.call(a, 'GET', '/settings')).body,
    ];
    for (const body of bodies)
      expect(body).not.toMatch(/password|hash|secret|token/i);
  });

  it('says the same thing for an unknown account and a wrong password', async () => {
    const unknown = await h.anonymous('POST', '/auth/login', {
      email: `nobody-${randomUUID()}@example.com`,
      password: 'whatever-password',
    });
    const wrong = await h.anonymous('POST', '/auth/login', {
      email: a.email,
      password: 'whatever-password',
    });
    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.body).toBe(wrong.body);
  });
});
