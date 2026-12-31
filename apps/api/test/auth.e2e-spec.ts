import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { configureApp } from '../src/configure-app.js';
import { Argon2PasswordHasher } from '../src/modules/auth/argon2-password-hasher.js';
import { openTestDatabase } from './test-database.js';

const password = 'a-strong-password';
let app: NestFastifyApplication;
let pool: Pool;
const createdEmails: string[] = [];

async function createUser(isActive = true) {
  const email = `auth-${randomUUID()}@example.com`;
  const hash = await new Argon2PasswordHasher().hash(password);
  await pool.query(
    'INSERT INTO users (name, email, password_hash, is_active) VALUES ($1, $2, $3, $4)',
    ['Auth Fixture', email, hash, isActive],
  );
  createdEmails.push(email);
  return email;
}

const login = (body: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: body });

beforeAll(async () => {
  pool = await openTestDatabase();
  vi.stubEnv('DATABASE_URL', pool.options.connectionString as string);
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('API_PREFIX', 'api');
  vi.stubEnv('API_VERSION', '1');
  vi.stubEnv('CORS_ORIGINS', 'http://localhost:3001');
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
});

afterAll(async () => {
  try {
    await app?.close();
    await pool?.query('DELETE FROM users WHERE email = ANY($1)', [
      createdEmails,
    ]);
  } finally {
    await pool?.end();
    vi.unstubAllEnvs();
  }
});

describe('POST /api/v1/auth/login', () => {
  it('accepts valid credentials and never returns the password hash', async () => {
    const email = await createUser();
    const response = await login({ email, password });
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(response.json().user).toMatchObject({ email });
    expect(response.body).not.toMatch(/argon2|password|hash/i);
    const { rows } = await pool.query(
      'SELECT last_login_at FROM users WHERE email = $1',
      [email],
    );
    expect(rows[0].last_login_at).not.toBeNull();
  });

  it('rejects login from an untrusted browser origin before issuing cookies', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: 'https://example.org' },
      payload: { email: await createUser(), password },
    });
    expect(response.statusCode).toBe(403);
    expect(response.cookies).toHaveLength(0);
  });

  it('is case-insensitive on the e-mail', async () => {
    const email = await createUser();
    expect(
      (await login({ email: email.toUpperCase(), password })).statusCode,
    ).toBe(200);
  });

  it('returns the same 401 for wrong password, unknown e-mail and inactive user', async () => {
    const active = await createUser();
    const inactive = await createUser(false);
    const responses = await Promise.all([
      login({ email: active, password: 'wrong-password' }),
      login({ email: `nobody-${randomUUID()}@example.com`, password }),
      login({ email: inactive, password }),
    ]);
    for (const response of responses) {
      expect(response.statusCode).toBe(401);
      expect(response.json()).toEqual(responses[0]!.json());
    }
  });

  it('rejects malformed bodies without touching the database', async () => {
    expect((await login({ email: 'not-an-email', password })).statusCode).toBe(
      400,
    );
    expect(
      (await login({ email: 'a@b.co', password: 'x'.repeat(129) })).statusCode,
    ).toBe(400);
    expect(
      (await login({ email: 'a@b.co', password, role: 'OWNER' })).statusCode,
    ).toBe(400);
  });

  it('rate-limits repeated attempts against one account', async () => {
    const email = await createUser();
    const statuses: number[] = [];
    for (let i = 0; i < 7; i += 1) {
      statuses.push(
        (await login({ email, password: 'wrong-password' })).statusCode,
      );
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429]);
    // Even the right password is refused while the account is throttled.
    expect((await login({ email, password })).statusCode).toBe(429);
  });
});
