import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { configureApp } from '../src/configure-app.js';
import {
  PasswordResetNotifier,
  type PasswordResetMessage,
} from '../src/modules/auth/password-reset-notifier.js';
import { Argon2PasswordHasher } from '../src/modules/auth/argon2-password-hasher.js';
import { StoreProvisioningService } from '../src/modules/stores/store-provisioning.service.js';
import { openTestDatabase } from './test-database.js';

const origin = 'http://localhost:3001';
let app: NestFastifyApplication;
let pool: Pool;
let provisioning: StoreProvisioningService;
const sent: PasswordResetMessage[] = [];
const emails: string[] = [];
const slugs: string[] = [];

const input = (
  overrides: Partial<Parameters<StoreProvisioningService['provision']>[0]> = {},
) => {
  const id = randomUUID().slice(0, 8);
  const slug = `shop-${id}`;
  const ownerEmail = `owner-${id}@example.com`;
  slugs.push(slug);
  emails.push(ownerEmail);
  return {
    storeName: 'Loja Teste',
    slug,
    storeType: 'PERFUME' as const,
    ownerName: 'Dona da Loja',
    ownerEmail,
    ...overrides,
  };
};

beforeAll(async () => {
  pool = await openTestDatabase();
  vi.stubEnv('DATABASE_URL', pool.options.connectionString as string);
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('API_PREFIX', 'api');
  vi.stubEnv('API_VERSION', '1');
  vi.stubEnv('CORS_ORIGINS', origin);
  const { AppModule } = await import('../src/app.module.js');
  const fixture = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PasswordResetNotifier)
    .useValue({
      send: async (m: PasswordResetMessage) => {
        sent.push(m);
      },
    })
    .compile();
  app = fixture.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { logger: false },
  );
  await configureApp(app);
  await app.init();
  provisioning = app.get(StoreProvisioningService);
});

afterAll(async () => {
  try {
    await app?.close();
    await pool?.query(
      'DELETE FROM store_members WHERE store_id IN (SELECT id FROM stores WHERE slug = ANY($1))',
      [slugs],
    );
    await pool?.query(
      'DELETE FROM store_settings WHERE store_id IN (SELECT id FROM stores WHERE slug = ANY($1))',
      [slugs],
    );
    await pool?.query(
      'DELETE FROM categories WHERE store_id IN (SELECT id FROM stores WHERE slug = ANY($1))',
      [slugs],
    );
    await pool?.query('DELETE FROM stores WHERE slug = ANY($1)', [slugs]);
    await pool?.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  } finally {
    await pool?.end();
    vi.unstubAllEnvs();
  }
});

describe('store provisioning', () => {
  it('creates the store, its settings, the owner and the membership together', async () => {
    const data = input();
    const result = await provisioning.provision(data);
    const { rows } = await pool.query(
      `SELECT s.store_type, s.custom_domain, m.role, u.email,
              (SELECT count(*)::int FROM store_settings WHERE store_id = s.id) AS settings
       FROM stores s
       JOIN store_members m ON m.store_id = s.id
       JOIN users u ON u.id = m.user_id
       WHERE s.id = $1`,
      [result.storeId],
    );
    expect(rows).toEqual([
      {
        store_type: 'PERFUME',
        custom_domain: null,
        role: 'OWNER',
        email: data.ownerEmail,
        settings: 1,
      },
    ]);
    expect(result.ownerCreated).toBe(true);
  });

  it('gives the owner no usable password, only a reset link', async () => {
    const data = input();
    await provisioning.provision(data);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: data.ownerEmail, password: 'password' },
    });
    expect(login.statusCode).toBe(401);

    const message = sent.find((m) => m.email === data.ownerEmail)!;
    const reset = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/password/reset',
      payload: { token: message.token, password: 'owner-chosen-password' },
    });
    expect(reset.statusCode).toBe(204);
    const ok = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: data.ownerEmail, password: 'owner-chosen-password' },
    });
    expect(ok.statusCode).toBe(200);
  });

  it('is all-or-nothing: a taken slug leaves no store, owner or membership', async () => {
    const first = input();
    await provisioning.provision(first);
    const second = input({ slug: first.slug });
    await expect(provisioning.provision(second)).rejects.toThrow(
      'Store slug is already in use',
    );
    const { rows } = await pool.query('SELECT 1 FROM users WHERE email = $1', [
      second.ownerEmail,
    ]);
    expect(rows).toHaveLength(0);
    expect(sent.some((m) => m.email === second.ownerEmail)).toBe(false);
  });

  it('keeps the password of an owner who already has an account', async () => {
    const email = `existing-${randomUUID()}@example.com`;
    emails.push(email);
    const hash = await new Argon2PasswordHasher().hash('existing-password-1');
    await pool.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)',
      ['Existing', email, hash],
    );
    const result = await provisioning.provision(input({ ownerEmail: email }));
    expect(result.ownerCreated).toBe(false);
    expect(sent.some((m) => m.email === email)).toBe(false);
    const login = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'existing-password-1' },
    });
    expect(login.statusCode).toBe(200);
  });

  it.each([
    'Admin',
    'api',
    'a',
    'has space',
    'under_score',
    '-lead',
    'trail-',
    'dou--ble',
    'x'.repeat(61),
  ])('rejects the slug %j', async (slug) => {
    await expect(provisioning.provision(input({ slug }))).rejects.toThrow(
      'Invalid or reserved slug',
    );
  });

  it('rejects an unknown store type and a bad email', async () => {
    await expect(
      provisioning.provision(input({ storeType: 'FOOD' as never })),
    ).rejects.toThrow('Unknown store type');
    await expect(
      provisioning.provision(input({ ownerEmail: 'not-an-email' })),
    ).rejects.toThrow('Invalid owner email');
  });

  it('makes the slug case-insensitive and unique', async () => {
    const data = input();
    await provisioning.provision(data);
    await expect(
      provisioning.provision(input({ slug: data.slug.toUpperCase() })),
    ).rejects.toThrow('Store slug is already in use');
  });
});
