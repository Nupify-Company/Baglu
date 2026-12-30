import { randomUUID } from 'node:crypto';
import { Controller, Get } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { sql } from 'drizzle-orm';
import type { Pool } from 'pg';
import { CurrentTenant } from '../src/common/decorators/current-tenant.decorator.js';
import { TenantScoped } from '../src/common/decorators/tenant-scoped.decorator.js';
import { configureApp } from '../src/configure-app.js';
import { DatabaseService } from '../src/database/database.service.js';
import { products } from '../src/database/schema/index.js';
import { PasswordService } from '../src/modules/auth/password.service.js';
import { TenancyModule } from '../src/modules/tenancy/tenancy.module.js';
import { TenantDatabase } from '../src/modules/tenancy/tenant-database.service.js';
import type { TenantContext } from '../src/modules/tenancy/tenant.guard.js';
import { openTestDatabase } from './test-database.js';

const origin = 'http://localhost:3001';
const password = 'a-strong-password';
let app: NestFastifyApplication;
let owner: Pool; // superuser fixtures connection, bypasses RLS
let tenants: TenantDatabase;
let database: DatabaseService;

const storeIds: string[] = [];
const emails: string[] = [];

@Controller('probe-tenant')
class ProbeTenantController {
  constructor(private readonly tenantDb: TenantDatabase) {}

  @TenantScoped()
  @Get()
  async products(@CurrentTenant() tenant: TenantContext) {
    const rows = await this.tenantDb.run(tenant, (tx) =>
      tx.select({ name: products.name }).from(products),
    );
    return { tenant, products: rows.map((row) => row.name).sort() };
  }
}

interface World {
  storeA: string;
  storeB: string;
  userA: { id: string; email: string };
  userB: { id: string; email: string };
}
let world: World;

async function createStore(label: string) {
  const {
    rows: [row],
  } = await owner.query(
    "INSERT INTO stores (name, slug, store_type) VALUES ($1, $2, 'PERFUME') RETURNING id",
    [label, `${label}-${randomUUID()}`],
  );
  storeIds.push(row.id);
  return row.id as string;
}

async function createUser(label: string) {
  const email = `${label}-${randomUUID()}@example.com`;
  const hash = await new PasswordService().hash(password);
  const {
    rows: [row],
  } = await owner.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
    [label, email, hash],
  );
  emails.push(email);
  return { id: row.id as string, email };
}

const addMember = (storeId: string, userId: string, role = 'OWNER') =>
  owner.query(
    'INSERT INTO store_members (store_id, user_id, role) VALUES ($1, $2, $3)',
    [storeId, userId, role],
  );

const addProduct = (storeId: string, name: string) =>
  owner.query(
    "INSERT INTO products (store_id, gender, name, slug, price) VALUES ($1, 'UNISEX', $2, $3, '100.00')",
    [storeId, name, randomUUID()],
  );

async function loginCookie(email: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
  return response.cookies.find((c) => c.name === 'baglu_at')!.value;
}

beforeAll(async () => {
  owner = await openTestDatabase();
  vi.stubEnv('DATABASE_URL', owner.options.connectionString as string);
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('API_PREFIX', 'api');
  vi.stubEnv('API_VERSION', '1');
  vi.stubEnv('CORS_ORIGINS', origin);
  const { AppModule } = await import('../src/app.module.js');
  const fixture = await Test.createTestingModule({
    imports: [AppModule, TenancyModule],
    controllers: [ProbeTenantController],
  }).compile();
  app = fixture.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  tenants = app.get(TenantDatabase, { strict: false });
  database = app.get(DatabaseService, { strict: false });

  world = {
    storeA: await createStore('store-a'),
    storeB: await createStore('store-b'),
    userA: await createUser('user-a'),
    userB: await createUser('user-b'),
  };
  await addMember(world.storeA, world.userA.id);
  await addMember(world.storeB, world.userB.id);
  await addProduct(world.storeA, 'A product 1');
  await addProduct(world.storeA, 'A product 2');
  await addProduct(world.storeB, 'B product 1');
});

afterAll(async () => {
  try {
    await app?.close();
    await owner?.query('DELETE FROM products WHERE store_id = ANY($1)', [
      storeIds,
    ]);
    await owner?.query('DELETE FROM store_members WHERE store_id = ANY($1)', [
      storeIds,
    ]);
    await owner?.query('DELETE FROM stores WHERE id = ANY($1)', [storeIds]);
    await owner?.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  } finally {
    await owner?.end();
    vi.unstubAllEnvs();
  }
});

const tenantTables = [
  'store_members',
  'store_settings',
  'store_banners',
  'categories',
  'products',
  'product_categories',
  'product_variants',
  'product_images',
  'inventory_movements',
];

describe('database role and policies', () => {
  it('runs the API as a role that is neither superuser nor able to bypass RLS', async () => {
    const result = await database.db.execute(
      sql`SELECT current_user AS name, r.rolsuper, r.rolbypassrls
          FROM pg_roles r WHERE r.rolname = current_user`,
    );
    expect(result.rows[0]).toEqual({
      name: 'baglu_app',
      rolsuper: false,
      rolbypassrls: false,
    });
  });

  it('enables and forces RLS on every tenant table', async () => {
    const { rows } = await owner.query(
      `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
       WHERE relnamespace = 'public'::regnamespace AND relname = ANY($1)
       ORDER BY relname`,
      [[...tenantTables, 'stores']],
    );
    expect(rows).toHaveLength(tenantTables.length + 1);
    for (const row of rows) {
      expect(row, row.relname).toMatchObject({
        relrowsecurity: true,
        relforcerowsecurity: true,
      });
    }
  });

  it('has an index that starts with store_id on every tenant table', async () => {
    const { rows } = await owner.query(
      `SELECT c.relname FROM pg_class c
       WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY($1)
         AND NOT EXISTS (
           SELECT 1 FROM pg_index i
           JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
           WHERE i.indrelid = c.oid AND a.attname = 'store_id')`,
      [tenantTables],
    );
    expect(rows.map((row) => row.relname)).toEqual([]);
  });
});

describe('row-level isolation', () => {
  it('returns nothing from tenant tables when no scope is set', async () => {
    for (const table of ['products', 'store_members', 'stores']) {
      const result = await database.db.execute(
        sql.raw(`SELECT count(*)::int AS n FROM ${table}`),
      );
      expect(result.rows[0], table).toEqual({ n: 0 });
    }
  });

  it('shows a store only its own rows, even for an unfiltered query', async () => {
    const a = await tenants.run({ storeId: world.storeA }, (tx) =>
      tx.select({ name: products.name }).from(products),
    );
    const b = await tenants.run({ storeId: world.storeB }, (tx) =>
      tx.select({ name: products.name }).from(products),
    );
    expect(a.map((r) => r.name).sort()).toEqual(['A product 1', 'A product 2']);
    expect(b.map((r) => r.name)).toEqual(['B product 1']);
  });

  it('does not leak the scope to the next transaction on the same pool', async () => {
    await tenants.run({ storeId: world.storeA }, (tx) =>
      tx.select().from(products),
    );
    const after = await database.db.select().from(products);
    expect(after).toEqual([]);
  });

  it('rejects writing a row for another store', async () => {
    const attempt = tenants.run({ storeId: world.storeA }, (tx) =>
      tx.insert(products).values({
        storeId: world.storeB,
        gender: 'UNISEX',
        name: 'Planted',
        slug: randomUUID(),
        price: '1.00',
      }),
    );
    await expect(attempt).rejects.toThrow();
    const { rows } = await owner.query(
      "SELECT 1 FROM products WHERE name = 'Planted'",
    );
    expect(rows).toHaveLength(0);
  });

  it('cannot update or delete rows of another store', async () => {
    const result = await tenants.run({ storeId: world.storeA }, async (tx) => {
      const updated = await tx.execute(
        sql`UPDATE products SET name = 'Hijacked' WHERE store_id = ${world.storeB} RETURNING id`,
      );
      const deleted = await tx.execute(
        sql`DELETE FROM products WHERE store_id = ${world.storeB} RETURNING id`,
      );
      return [updated.rows.length, deleted.rows.length];
    });
    expect(result).toEqual([0, 0]);
    const { rows } = await owner.query(
      'SELECT name FROM products WHERE store_id = $1',
      [world.storeB],
    );
    expect(rows).toEqual([{ name: 'B product 1' }]);
  });

  it('lets a user list only their own memberships and stores', async () => {
    const mine = await tenants.run({ userId: world.userA.id }, async (tx) => {
      const members = await tx.execute(sql`SELECT store_id FROM store_members`);
      const visible = await tx.execute(sql`SELECT id FROM stores`);
      return { members: members.rows, visible: visible.rows };
    });
    expect(mine.members).toEqual([{ store_id: world.storeA }]);
    expect(mine.visible).toEqual([{ id: world.storeA }]);
  });

  it('does not let a user scope write memberships', async () => {
    await expect(
      tenants.run({ userId: world.userA.id }, (tx) =>
        tx.execute(
          sql`INSERT INTO store_members (store_id, user_id, role)
              VALUES (${world.storeB}, ${world.userA.id}, 'OWNER')`,
        ),
      ),
    ).rejects.toThrow();
  });

  it('refuses a scope that is not a UUID', () => {
    expect(() =>
      tenants.run({ storeId: "x'; DROP TABLE products;--" }, async () => 1),
    ).toThrow('Tenant scope must contain UUIDs');
  });
});

describe('X-Store-Id guard', () => {
  const get = (cookie: string | undefined, storeId?: string) =>
    app.inject({
      method: 'GET',
      url: '/api/v1/probe-tenant',
      cookies: cookie ? { baglu_at: cookie } : {},
      headers: storeId ? { 'x-store-id': storeId } : {},
    });

  it('requires authentication first', async () => {
    expect((await get(undefined, world.storeA)).statusCode).toBe(401);
  });

  it('requires a valid X-Store-Id header', async () => {
    const at = await loginCookie(world.userA.email);
    expect((await get(at)).statusCode).toBe(400);
    expect((await get(at, 'not-a-uuid')).statusCode).toBe(400);
  });

  it('gives a member their own store and only its data', async () => {
    const at = await loginCookie(world.userA.email);
    const response = await get(at, world.storeA);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      tenant: { storeId: world.storeA, userId: world.userA.id, role: 'OWNER' },
      products: ['A product 1', 'A product 2'],
    });
  });

  it('gives the same 403 for another store and for a store that does not exist', async () => {
    const at = await loginCookie(world.userA.email);
    const other = await get(at, world.storeB);
    const missing = await get(at, randomUUID());
    expect(other.statusCode).toBe(403);
    expect(missing.statusCode).toBe(403);
    expect(other.json()).toEqual(missing.json());
  });

  it('refuses a suspended store', async () => {
    const suspended = await createStore('store-suspended');
    const user = await createUser('user-suspended');
    await addMember(suspended, user.id);
    const at = await loginCookie(user.email);
    expect((await get(at, suspended)).statusCode).toBe(200);
    await owner.query("UPDATE stores SET status = 'SUSPENDED' WHERE id = $1", [
      suspended,
    ]);
    expect((await get(at, suspended)).statusCode).toBe(403);
  });
});
