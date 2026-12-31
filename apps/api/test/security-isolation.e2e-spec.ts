import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { Pool, PoolClient } from 'pg';
import { configureApp } from '../src/configure-app.js';
import { Argon2PasswordHasher } from '../src/modules/auth/argon2-password-hasher.js';
import { openTestDatabase } from './test-database.js';

const origin = 'http://localhost:3001';
const password = 'a-strong-password';
type Role = 'OWNER' | 'ADMIN' | 'STAFF';
const ROLES: Role[] = ['OWNER', 'ADMIN', 'STAFF'];

interface Actor {
  id: string;
  email: string;
  at: string;
}
interface Tenant {
  storeId: string;
  actors: Record<Role, Actor>;
}

let app: NestFastifyApplication;
let pool: Pool;
let a: Tenant;
let b: Tenant;
const storeIds: string[] = [];
const emails: string[] = [];

async function createStore(label: string) {
  const {
    rows: [row],
  } = await pool.query(
    "INSERT INTO stores (name, slug, store_type) VALUES ($1, $2, 'PERFUME') RETURNING id",
    [label, `${label}-${randomUUID()}`],
  );
  storeIds.push(row.id);
  return row.id as string;
}

async function createActor(storeId: string, role: Role): Promise<Actor> {
  const email = `${role.toLowerCase()}-${randomUUID()}@example.com`;
  const hash = await new Argon2PasswordHasher().hash(password);
  const {
    rows: [user],
  } = await pool.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
    [role, email, hash],
  );
  emails.push(email);
  await pool.query(
    'INSERT INTO store_members (store_id, user_id, role) VALUES ($1, $2, $3)',
    [storeId, user.id, role],
  );
  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
  return {
    id: user.id,
    email,
    at: login.cookies.find((c) => c.name === 'baglu_at')!.value,
  };
}

async function createTenant(label: string): Promise<Tenant> {
  const storeId = await createStore(label);
  const actors = {} as Record<Role, Actor>;
  for (const role of ROLES) actors[role] = await createActor(storeId, role);
  await pool.query('INSERT INTO store_settings (store_id) VALUES ($1)', [
    storeId,
  ]);
  await pool.query(
    "INSERT INTO store_banners (store_id, image_url) VALUES ($1, 'https://example.com/b.png')",
    [storeId],
  );
  await pool.query(
    "INSERT INTO categories (store_id, name, slug) VALUES ($1, 'Cat', $2)",
    [storeId, randomUUID()],
  );
  await pool.query(
    "INSERT INTO products (store_id, name, slug, price_cents) VALUES ($1, 'P', $2, 1000)",
    [storeId, randomUUID()],
  );
  return { storeId, actors };
}

const members = (
  actor: Actor,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  storeHeader: string | string[] | undefined,
  path = '',
  payload?: Record<string, unknown>,
) =>
  app.inject({
    method,
    url: `/api/v1/stores/current/members${path}`,
    headers: {
      origin,
      ...(storeHeader === undefined ? {} : { 'x-store-id': storeHeader }),
    },
    cookies: { baglu_at: actor.at },
    payload,
  });

const memberCount = async (storeId: string) =>
  (
    await pool.query(
      'SELECT count(*)::int AS n FROM store_members WHERE store_id = $1',
      [storeId],
    )
  ).rows[0].n as number;

beforeAll(async () => {
  pool = await openTestDatabase();
  vi.stubEnv('DATABASE_URL', pool.options.connectionString as string);
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('API_PREFIX', 'api');
  vi.stubEnv('API_VERSION', '1');
  vi.stubEnv('CORS_ORIGINS', origin);
  const { AppModule } = await import('../src/app.module.js');
  const fixture = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  app = fixture.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  a = await createTenant('store-a');
  b = await createTenant('store-b');
});

afterAll(async () => {
  try {
    await app?.close();
    for (const table of [
      'products',
      'categories',
      'store_banners',
      'store_settings',
      'store_members',
    ]) {
      await pool?.query(`DELETE FROM ${table} WHERE store_id = ANY($1)`, [
        storeIds,
      ]);
    }
    await pool?.query('DELETE FROM stores WHERE id = ANY($1)', [storeIds]);
    await pool?.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  } finally {
    await pool?.end();
    vi.unstubAllEnvs();
  }
});

describe('cross-store access through the API', () => {
  it.each(ROLES)(
    'denies a %s of store A on every route of store B',
    async (role) => {
      const actor = a.actors[role];
      const before = await memberCount(b.storeId);
      const target = b.actors.STAFF.id;
      const attempts = await Promise.all([
        members(actor, 'GET', b.storeId),
        members(actor, 'POST', b.storeId, '', {
          email: actor.email,
          role: 'STAFF',
        }),
        members(actor, 'PATCH', b.storeId, `/${target}`, { role: 'OWNER' }),
        members(actor, 'DELETE', b.storeId, `/${target}`),
      ]);
      expect(attempts.map((r) => r.statusCode)).toEqual([403, 403, 403, 403]);
      expect(await memberCount(b.storeId)).toBe(before);
    },
  );

  it('answers identically for a foreign store and for one that does not exist', async () => {
    const foreign = await members(a.actors.OWNER, 'GET', b.storeId);
    const missing = await members(a.actors.OWNER, 'GET', randomUUID());
    expect(foreign.statusCode).toBe(missing.statusCode);
    expect(foreign.json()).toEqual(missing.json());
  });

  it('cannot be fooled by a malformed or repeated X-Store-Id header', async () => {
    const owner = a.actors.OWNER;
    for (const header of [
      '',
      'not-a-uuid',
      `${a.storeId},${b.storeId}`,
      `${a.storeId} `,
      `'; DROP TABLE stores;--`,
    ]) {
      const response = await members(owner, 'GET', header);
      expect([400, 403], `header ${JSON.stringify(header)}`).toContain(
        response.statusCode,
      );
    }
    expect((await members(owner, 'GET', undefined)).statusCode).toBe(400);
  });

  it('accepts an upper-case UUID for the own store and still scopes it correctly', async () => {
    const response = await members(
      a.actors.OWNER,
      'GET',
      a.storeId.toUpperCase(),
    );
    expect(response.statusCode).toBe(200);
    const ids = (response.json() as { userId: string }[]).map((m) => m.userId);
    expect(ids).not.toContain(b.actors.OWNER.id);
  });
});

describe('privilege escalation', () => {
  it('stops staff from managing members at all', async () => {
    const staff = a.actors.STAFF;
    expect((await members(staff, 'GET', a.storeId)).statusCode).toBe(403);
    expect(
      (
        await members(staff, 'PATCH', a.storeId, `/${staff.id}`, {
          role: 'OWNER',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await members(staff, 'POST', a.storeId, '', {
          email: staff.email,
          role: 'OWNER',
        })
      ).statusCode,
    ).toBe(403);
  });

  it('stops an admin from becoming or creating an owner, or demoting one', async () => {
    const admin = a.actors.ADMIN;
    expect(
      (
        await members(admin, 'PATCH', a.storeId, `/${admin.id}`, {
          role: 'OWNER',
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await members(admin, 'POST', a.storeId, '', {
          email: `x-${randomUUID()}@example.com`,
          name: 'X',
          role: 'OWNER',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await members(admin, 'PATCH', a.storeId, `/${a.actors.OWNER.id}`, {
          role: 'STAFF',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await members(admin, 'DELETE', a.storeId, `/${a.actors.OWNER.id}`))
        .statusCode,
    ).toBe(403);
    const { rows } = await pool.query(
      'SELECT role FROM store_members WHERE store_id = $1 AND user_id = ANY($2) ORDER BY role',
      [a.storeId, [a.actors.OWNER.id, a.actors.ADMIN.id]],
    );
    expect(rows.map((r) => r.role).sort((x, y) => x.localeCompare(y))).toEqual([
      'ADMIN',
      'OWNER',
    ]);
  });

  it('rejects a role that does not exist', async () => {
    const response = await members(
      a.actors.OWNER,
      'PATCH',
      a.storeId,
      `/${a.actors.STAFF.id}`,
      { role: 'SUPERADMIN' },
    );
    expect(response.statusCode).toBe(400);
  });

  it('ignores a store id smuggled into the body', async () => {
    const email = `smuggle-${randomUUID()}@example.com`;
    emails.push(email);
    const response = await members(a.actors.OWNER, 'POST', a.storeId, '', {
      email,
      name: 'Smuggler',
      role: 'STAFF',
      storeId: b.storeId,
    });
    expect([201, 400]).toContain(response.statusCode);
    const { rows } = await pool.query(
      `SELECT 1 FROM store_members m JOIN users u ON u.id = m.user_id
       WHERE u.email = $1 AND m.store_id = $2`,
      [email, b.storeId],
    );
    expect(rows).toHaveLength(0);
  });
});

describe('access changes take effect immediately', () => {
  it('locks out a member as soon as they are removed, session or not', async () => {
    const extra = await createActor(a.storeId, 'STAFF');
    const catalogBefore = await members(a.actors.OWNER, 'GET', a.storeId);
    expect(catalogBefore.statusCode).toBe(200);
    expect((await members(extra, 'GET', a.storeId)).statusCode).toBe(403);
    await members(a.actors.OWNER, 'DELETE', a.storeId, `/${extra.id}`);
    expect((await members(extra, 'GET', a.storeId)).statusCode).toBe(403);
  });

  it('rejects the session of a deactivated user', async () => {
    const extra = await createActor(a.storeId, 'ADMIN');
    expect((await members(extra, 'GET', a.storeId)).statusCode).toBe(200);
    await pool.query('UPDATE users SET is_active = false WHERE id = $1', [
      extra.id,
    ]);
    expect((await members(extra, 'GET', a.storeId)).statusCode).toBe(401);
  });
});

// Queries below talk to PostgreSQL directly as the application role, with no
// application code filtering anything: only row-level security stands between
// the two stores.
const TENANT_TABLES = [
  'store_settings',
  'store_banners',
  'categories',
  'products',
  'store_members',
] as const;

async function asApp<T>(
  scope: { storeId?: string; userId?: string },
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE baglu_app');
    await client.query(
      "SELECT set_config('app.current_store_id', $1, true), set_config('app.current_user_id', $2, true)",
      [scope.storeId ?? '', scope.userId ?? ''],
    );
    return await work(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

describe('row-level security, queried directly as the application role', () => {
  it('shows each store only its own rows in every tenant table', async () => {
    for (const table of TENANT_TABLES) {
      const rows = await asApp({ storeId: a.storeId }, (c) =>
        c.query(`SELECT store_id FROM ${table}`),
      );
      expect(rows.rows.length, table).toBeGreaterThan(0);
      expect(
        rows.rows.every((r) => r.store_id === a.storeId),
        table,
      ).toBe(true);
    }
  });

  it('shows nothing without a scope', async () => {
    for (const table of [...TENANT_TABLES, 'stores']) {
      const { rows } = await asApp({}, (c) =>
        c.query(`SELECT count(*)::int AS n FROM ${table}`),
      );
      expect(rows[0].n, table).toBe(0);
    }
  });

  it('blocks reading another store even when asked for it by id', async () => {
    for (const table of TENANT_TABLES) {
      const { rows } = await asApp({ storeId: a.storeId }, (c) =>
        c.query(`SELECT 1 FROM ${table} WHERE store_id = $1`, [b.storeId]),
      );
      expect(rows, table).toHaveLength(0);
    }
  });

  it('blocks writing a row for another store', async () => {
    const inserts: Record<string, string> = {
      store_settings: 'INSERT INTO store_settings (store_id) VALUES ($1)',
      store_banners:
        "INSERT INTO store_banners (store_id, image_url) VALUES ($1, 'https://x.test/a.png')",
      categories:
        "INSERT INTO categories (store_id, name, slug) VALUES ($1, 'x', 'x')",
      products:
        "INSERT INTO products (store_id, name, slug, price_cents) VALUES ($1, 'x', 'x', 1000)",
    };
    for (const [table, sql] of Object.entries(inserts)) {
      await expect(
        asApp({ storeId: a.storeId }, (c) => c.query(sql, [b.storeId])),
        table,
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('cannot update or delete rows of another store', async () => {
    const outcomes = await asApp({ storeId: a.storeId }, async (c) => {
      const update = await c.query(
        'UPDATE products SET name = $2 WHERE store_id = $1',
        [b.storeId, 'hijacked'],
      );
      const del = await c.query('DELETE FROM categories WHERE store_id = $1', [
        b.storeId,
      ]);
      const members = await c.query(
        'DELETE FROM store_members WHERE store_id = $1',
        [b.storeId],
      );
      return [update.rowCount, del.rowCount, members.rowCount];
    });
    expect(outcomes).toEqual([0, 0, 0]);
  });

  it('cannot move a row of its own store into another store', async () => {
    await expect(
      asApp({ storeId: a.storeId }, (c) =>
        c.query('UPDATE products SET store_id = $1 WHERE store_id = $2', [
          b.storeId,
          a.storeId,
        ]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('keeps a user scope from seeing other stores or memberships', async () => {
    const result = await asApp({ userId: a.actors.OWNER.id }, async (c) => ({
      members: (await c.query('SELECT store_id FROM store_members')).rows,
      visibleStores: (await c.query('SELECT id FROM stores')).rows,
      products: (await c.query('SELECT 1 FROM products')).rows,
    }));
    expect(result.members.map((r) => r.store_id)).toEqual([a.storeId]);
    expect(result.visibleStores.map((r) => r.id)).toEqual([a.storeId]);
    expect(result.products).toHaveLength(0);
  });
});

describe('the application role cannot bypass row-level security', () => {
  it('is neither a superuser nor allowed to bypass RLS, and owns nothing', async () => {
    const { rows } = await pool.query(
      `SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolcanlogin
       FROM pg_roles WHERE rolname = 'baglu_app'`,
    );
    expect(rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolcanlogin: false,
    });
    const owned = await pool.query(
      `SELECT count(*)::int AS n FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner
       WHERE r.rolname = 'baglu_app'`,
    );
    expect(owned.rows[0].n).toBe(0);
  });

  it('cannot switch row security off', async () => {
    await expect(
      asApp({ storeId: a.storeId }, async (c) => {
        await c.query('SET LOCAL row_security = off');
        return c.query('SELECT * FROM products');
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('cannot disable RLS, drop policies or change the schema', async () => {
    for (const statement of [
      'ALTER TABLE products DISABLE ROW LEVEL SECURITY',
      'ALTER TABLE products NO FORCE ROW LEVEL SECURITY',
      'DROP POLICY products_tenant_isolation ON products',
      'ALTER ROLE baglu_app BYPASSRLS',
      'CREATE ROLE intruder SUPERUSER',
      'DROP TABLE products',
    ]) {
      await expect(
        asApp({ storeId: a.storeId }, (c) => c.query(statement)),
        statement,
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('cannot forge the scope for the next transaction', async () => {
    await asApp({ storeId: b.storeId }, (c) =>
      c.query('SELECT 1 FROM products'),
    );
    const { rows } = await asApp({}, (c) =>
      c.query('SELECT count(*)::int AS n FROM products'),
    );
    expect(rows[0].n).toBe(0);
  });
});

describe('platform impersonations are row-secured', () => {
  const adminIds: string[] = [];
  let first: string;
  let second: string;

  async function admin(label: string) {
    const {
      rows: [row],
    } = await pool.query(
      'INSERT INTO platform_admins (email, name) VALUES ($1, $2) RETURNING id',
      [`${label}-${randomUUID()}@example.com`, label],
    );
    adminIds.push(row.id);
    return row.id as string;
  }

  async function asAdmin<T>(
    adminId: string,
    work: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE baglu_app');
      await client.query(
        "SELECT set_config('app.platform_admin_id', $1, true)",
        [adminId],
      );
      return await work(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  beforeAll(async () => {
    first = await admin('first');
    second = await admin('second');
    await pool.query(
      `INSERT INTO platform_impersonations (admin_id, store_id, reason, expires_at)
       VALUES ($1, $3, 'support', now() + interval '1 hour'),
              ($2, $3, 'support', now() + interval '1 hour')`,
      [first, second, a.storeId],
    );
  });
  afterAll(async () => {
    await pool.query(
      'DELETE FROM platform_impersonations WHERE admin_id = ANY($1)',
      [adminIds],
    );
    await pool.query('DELETE FROM platform_admins WHERE id = ANY($1)', [
      adminIds,
    ]);
  });

  it('shows an admin only their own impersonations', async () => {
    const { rows } = await asAdmin(first, (c) =>
      c.query('SELECT admin_id FROM platform_impersonations'),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].admin_id).toBe(first);
  });

  it('shows nothing to a store scope or without a scope', async () => {
    for (const scope of [{ storeId: a.storeId }, {}]) {
      const { rows } = await asApp(scope, (c) =>
        c.query('SELECT count(*)::int AS n FROM platform_impersonations'),
      );
      expect(rows[0].n).toBe(0);
    }
  });

  it('refuses to create or end an impersonation for someone else', async () => {
    await expect(
      asAdmin(first, (c) =>
        c.query(
          `INSERT INTO platform_impersonations (admin_id, store_id, reason, expires_at)
           VALUES ($1, $2, 'forged', now() + interval '1 hour')`,
          [second, a.storeId],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    const { rowCount } = await asAdmin(first, (c) =>
      c.query(
        'UPDATE platform_impersonations SET ended_at = now() WHERE admin_id = $1',
        [second],
      ),
    );
    expect(rowCount).toBe(0);
  });
});
