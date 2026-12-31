import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { configureApp } from '../src/configure-app.js';
import { Argon2PasswordHasher } from '../src/modules/auth/argon2-password-hasher.js';
import {
  hashToken,
  SessionService,
} from '../src/modules/auth/session.service.js';
import { openTestDatabase } from './test-database.js';

const origin = 'http://localhost:3001';
const password = 'a-strong-password';
const createdEmails: string[] = [];
let app: NestFastifyApplication;
let pool: Pool;
let sessions: SessionService;

async function createUser() {
  const email = `session-${randomUUID()}@example.com`;
  const hash = await new Argon2PasswordHasher().hash(password);
  const {
    rows: [row],
  } = await pool.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
    ['Session Fixture', email, hash],
  );
  createdEmails.push(email);
  return { email, id: row.id as string };
}

type Cookies = { at: string; rt: string };

async function login(email: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
  expect(response.statusCode).toBe(200);
  return { response, cookies: pick(response.cookies) };
}

function pick(list: { name: string; value: string }[]): Cookies {
  const value = (name: string) => list.find((c) => c.name === name)!.value;
  return { at: value('baglu_at'), rt: value('baglu_rt') };
}

const post = (
  path: string,
  cookies: Partial<Cookies>,
  headers: Record<string, string> = { origin },
) =>
  app.inject({
    method: 'POST',
    url: `/api/v1/auth/${path}`,
    headers,
    cookies: {
      ...(cookies.at ? { baglu_at: cookies.at } : {}),
      ...(cookies.rt ? { baglu_rt: cookies.rt } : {}),
    },
  });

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
  sessions = app.get(SessionService, { strict: false });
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

it('login sets HttpOnly SameSite=Lax cookies, scopes the refresh cookie and stores only digests', async () => {
  const { email, id } = await createUser();
  const { response, cookies } = await login(email);
  const at = response.cookies.find((c) => c.name === 'baglu_at')!;
  const rt = response.cookies.find((c) => c.name === 'baglu_rt')!;
  expect(at).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
  expect(rt).toMatchObject({
    httpOnly: true,
    sameSite: 'Lax',
    path: '/api/v1/auth',
  });
  expect(response.body).not.toContain(cookies.at);
  expect(response.body).not.toContain(cookies.rt);
  const { rows } = await pool.query(
    'SELECT access_token_hash, refresh_token_hash FROM sessions WHERE user_id = $1',
    [id],
  );
  expect(rows[0]).toEqual({
    access_token_hash: hashToken(cookies.at),
    refresh_token_hash: hashToken(cookies.rt),
  });
  await expect(sessions.validateAccessToken(cookies.at)).resolves.toMatchObject(
    {
      user: { id, email },
    },
  );
});

it('refresh rotates the tokens and revokes the session if the old one is replayed', async () => {
  const { email } = await createUser();
  const { cookies } = await login(email);

  const refreshed = await post('refresh', cookies);
  expect(refreshed.statusCode).toBe(200);
  const next = pick(refreshed.cookies);
  expect(next.rt).not.toBe(cookies.rt);
  expect(next.at).not.toBe(cookies.at);
  await expect(sessions.validateAccessToken(next.at)).resolves.not.toBeNull();

  const replay = await post('refresh', cookies);
  expect(replay.statusCode).toBe(401);
  expect((await post('refresh', next)).statusCode).toBe(401);
  await expect(sessions.validateAccessToken(next.at)).resolves.toBeNull();
});

it('refresh and logout require an allowed Origin and a refresh cookie', async () => {
  const { email } = await createUser();
  const { cookies } = await login(email);
  for (const path of ['refresh', 'logout']) {
    expect((await post(path, cookies, {})).statusCode).toBe(403);
    expect(
      (await post(path, cookies, { origin: 'https://evil.example' }))
        .statusCode,
    ).toBe(403);
  }
  expect((await post('refresh', {})).statusCode).toBe(401);
  // The rejected attempts did not consume the session.
  expect((await post('refresh', cookies)).statusCode).toBe(200);
});

it('logout revokes the session, clears the cookies and is idempotent', async () => {
  const { email } = await createUser();
  const { cookies } = await login(email);
  const out = await post('logout', cookies);
  expect(out.statusCode).toBe(204);
  expect(out.cookies.map((c) => c.name).sort()).toEqual([
    'baglu_at',
    'baglu_rt',
  ]);
  expect(out.cookies.every((c) => c.value === '')).toBe(true);
  await expect(sessions.validateAccessToken(cookies.at)).resolves.toBeNull();
  expect((await post('refresh', cookies)).statusCode).toBe(401);
  expect((await post('logout', cookies)).statusCode).toBe(204);
  expect((await post('logout', {})).statusCode).toBe(204);
});

it('rejects expired access, refresh and absolute lifetimes', async () => {
  const { email, id } = await createUser();
  const past = "now() - interval '1 minute'";
  const expire = (column: string) =>
    pool.query(`UPDATE sessions SET ${column} = ${past} WHERE user_id = $1`, [
      id,
    ]);

  const a = await login(email);
  await expire('access_expires_at');
  await expect(sessions.validateAccessToken(a.cookies.at)).resolves.toBeNull();
  expect((await post('refresh', a.cookies)).statusCode).toBe(200);

  const b = await login(email);
  await expire('refresh_expires_at');
  expect((await post('refresh', b.cookies)).statusCode).toBe(401);

  const c = await login(email);
  await expire('absolute_expires_at');
  await expect(sessions.validateAccessToken(c.cookies.at)).resolves.toBeNull();
  expect((await post('refresh', c.cookies)).statusCode).toBe(401);
});

it('stops a deactivated user from using or renewing a session', async () => {
  const { email, id } = await createUser();
  const { cookies } = await login(email);
  await pool.query('UPDATE users SET is_active = false WHERE id = $1', [id]);
  await expect(sessions.validateAccessToken(cookies.at)).resolves.toBeNull();
  expect((await post('refresh', cookies)).statusCode).toBe(401);
});
