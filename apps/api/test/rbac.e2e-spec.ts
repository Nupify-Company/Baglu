import { randomUUID } from 'node:crypto';
import { Controller, Delete, Get, Patch } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { RequirePermission } from '../src/common/decorators/require-permission.decorator.js';
import { TenantScoped } from '../src/common/decorators/tenant-scoped.decorator.js';
import { configureApp } from '../src/configure-app.js';
import { Argon2PasswordHasher } from '../src/modules/auth/argon2-password-hasher.js';
import { openTestDatabase } from './test-database.js';

const origin = 'http://localhost:3001';
const password = 'a-strong-password';
let app: NestFastifyApplication;
let owner: Pool;
let storeId: string;
const emails: string[] = [];
const tokens: Record<'OWNER' | 'ADMIN' | 'STAFF', string> = {} as never;

@TenantScoped()
@Controller('probe-rbac')
class ProbeRbacController {
  @RequirePermission('catalog:write')
  @Patch('catalog')
  catalog() {
    return { ok: true };
  }

  @RequirePermission('store:update')
  @Patch('store')
  update() {
    return { ok: true };
  }

  @RequirePermission('store:delete')
  @Delete('store')
  remove() {
    return { ok: true };
  }

  @RequirePermission('members:read')
  @Get('members')
  members() {
    return { ok: true };
  }
}

async function memberToken(role: 'OWNER' | 'ADMIN' | 'STAFF') {
  const email = `${role.toLowerCase()}-${randomUUID()}@example.com`;
  const hash = await new Argon2PasswordHasher().hash(password);
  const {
    rows: [user],
  } = await owner.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
    [role, email, hash],
  );
  emails.push(email);
  await owner.query(
    'INSERT INTO store_members (store_id, user_id, role) VALUES ($1, $2, $3)',
    [storeId, user.id, role],
  );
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
    imports: [AppModule],
    controllers: [ProbeRbacController],
  }).compile();
  app = fixture.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );
  await configureApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  const {
    rows: [store],
  } = await owner.query(
    "INSERT INTO stores (name, slug, store_type) VALUES ($1, $2, 'PERFUME') RETURNING id",
    ['rbac', `rbac-${randomUUID()}`],
  );
  storeId = store.id;
  for (const role of ['OWNER', 'ADMIN', 'STAFF'] as const) {
    tokens[role] = await memberToken(role);
  }
});

afterAll(async () => {
  try {
    await app?.close();
    await owner?.query('DELETE FROM store_members WHERE store_id = $1', [
      storeId,
    ]);
    await owner?.query('DELETE FROM stores WHERE id = $1', [storeId]);
    await owner?.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  } finally {
    await owner?.end();
    vi.unstubAllEnvs();
  }
});

const call = (
  role: 'OWNER' | 'ADMIN' | 'STAFF',
  method: 'GET' | 'PATCH' | 'DELETE',
  path: string,
) =>
  app.inject({
    method,
    url: `/api/v1/probe-rbac/${path}`,
    headers: { 'x-store-id': storeId, origin },
    cookies: { baglu_at: tokens[role] },
  });

describe('role-based access', () => {
  it.each([
    ['catalog', 'PATCH', { OWNER: 200, ADMIN: 200, STAFF: 200 }],
    ['store', 'PATCH', { OWNER: 200, ADMIN: 200, STAFF: 403 }],
    ['members', 'GET', { OWNER: 200, ADMIN: 200, STAFF: 403 }],
  ] as const)('%s %s', async (path, method, outcomes) => {
    for (const role of ['OWNER', 'ADMIN', 'STAFF'] as const) {
      const response = await call(role, method, path);
      expect(response.statusCode, `${role} ${path}`).toBe(outcomes[role]);
    }
  });

  it('lets only the owner close the store', async () => {
    expect((await call('OWNER', 'DELETE', 'store')).statusCode).toBe(200);
    expect((await call('ADMIN', 'DELETE', 'store')).statusCode).toBe(403);
    expect((await call('STAFF', 'DELETE', 'store')).statusCode).toBe(403);
  });

  it('answers 403 with a generic message', async () => {
    const response = await call('STAFF', 'DELETE', 'store');
    expect(response.json().message).toBe('Insufficient permissions');
  });

  it('keeps unauthenticated callers out with 401 before any role check', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/probe-rbac/members',
      headers: { 'x-store-id': storeId },
    });
    expect(response.statusCode).toBe(401);
  });
});
