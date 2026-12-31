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
import { openTestDatabase } from './test-database.js';

const origin = 'http://localhost:3001';
const oldPassword = 'the-old-password';
const newPassword = 'the-new-password-123';
let app: NestFastifyApplication;
let pool: Pool;
const sent: PasswordResetMessage[] = [];
const emails: string[] = [];

async function createUser() {
  const email = `reset-${randomUUID()}@example.com`;
  const hash = await new Argon2PasswordHasher().hash(oldPassword);
  await pool.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)',
    ['Reset Fixture', email, hash],
  );
  emails.push(email);
  return email;
}

const login = (email: string, password: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });

const forgot = (email: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/password/forgot',
    payload: { email },
  });

const reset = (token: string, password: string) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/auth/password/reset',
    payload: { token, password },
  });

const lastTokenFor = (email: string) =>
  [...sent].reverse().find((m) => m.email === email)!.token;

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
      send: async (message: PasswordResetMessage) => {
        sent.push(message);
      },
    })
    .compile();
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
    await pool?.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  } finally {
    await pool?.end();
    vi.unstubAllEnvs();
  }
});

describe('password recovery', () => {
  it('answers the same for a registered and an unknown email', async () => {
    const email = await createUser();
    const known = await forgot(email);
    const unknown = await forgot(`nobody-${randomUUID()}@example.com`);
    expect(known.statusCode).toBe(202);
    expect(unknown.statusCode).toBe(202);
    expect(known.json()).toEqual(unknown.json());
    expect(sent.some((m) => m.email === email)).toBe(true);
  });

  it('changes the password and invalidates the old one', async () => {
    const email = await createUser();
    await forgot(email);
    const response = await reset(lastTokenFor(email), newPassword);
    expect(response.statusCode).toBe(204);
    expect((await login(email, oldPassword)).statusCode).toBe(401);
    expect((await login(email, newPassword)).statusCode).toBe(200);
  });

  it('revokes every existing session', async () => {
    const email = await createUser();
    const session = await login(email, oldPassword);
    const at = session.cookies.find((c) => c.name === 'baglu_at')!.value;
    const me = () =>
      app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        cookies: { baglu_at: at },
      });
    expect((await me()).statusCode).toBe(200);
    await forgot(email);
    await reset(lastTokenFor(email), newPassword);
    expect((await me()).statusCode).toBe(401);
  });

  it('works only once', async () => {
    const email = await createUser();
    await forgot(email);
    const token = lastTokenFor(email);
    expect((await reset(token, newPassword)).statusCode).toBe(204);
    const again = await reset(token, 'another-new-password');
    expect(again.statusCode).toBe(400);
    expect((await login(email, newPassword)).statusCode).toBe(200);
  });

  it('retires an older token when a newer one is requested', async () => {
    const email = await createUser();
    await forgot(email);
    const first = lastTokenFor(email);
    await forgot(email);
    const second = lastTokenFor(email);
    expect((await reset(first, newPassword)).statusCode).toBe(400);
    expect((await reset(second, newPassword)).statusCode).toBe(204);
  });

  it('rejects an expired or made-up token with the same generic error', async () => {
    const email = await createUser();
    await forgot(email);
    const token = lastTokenFor(email);
    await pool.query(
      `UPDATE password_reset_tokens SET expires_at = now() - interval '1 minute'
       WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
      [email],
    );
    const expired = await reset(token, newPassword);
    const unknown = await reset('x'.repeat(43), newPassword);
    expect(expired.statusCode).toBe(400);
    expect(unknown.statusCode).toBe(400);
    expect(expired.json().message).toBe(unknown.json().message);
    expect((await login(email, oldPassword)).statusCode).toBe(200);
  });

  it('refuses a weak new password without spending the token', async () => {
    const email = await createUser();
    await forgot(email);
    const token = lastTokenFor(email);
    expect((await reset(token, 'short')).statusCode).toBe(400);
    expect((await reset(token, newPassword)).statusCode).toBe(204);
  });

  it('never stores the token itself', async () => {
    const email = await createUser();
    await forgot(email);
    const token = lastTokenFor(email);
    const { rows } = await pool.query(
      'SELECT token_hash FROM password_reset_tokens WHERE token_hash = $1',
      [token],
    );
    expect(rows).toHaveLength(0);
  });
});
