import { randomUUID } from 'node:crypto';
import { Controller, Get, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import type { Pool } from 'pg';
import { Public } from '../src/common/decorators/public.decorator.js';
import { configureApp } from '../src/configure-app.js';
import { Argon2PasswordHasher } from '../src/modules/auth/argon2-password-hasher.js';
import { openTestDatabase } from './test-database.js';

const origin = 'http://localhost:3001';
const password = 'a-strong-password';
const createdEmails: string[] = [];
let app: NestFastifyApplication;
let pool: Pool;

// Probe routes: nothing in the real API is both private and state-changing yet.
@Controller('probe')
class ProbeController {
  @Get('private')
  privateRead() {
    return { ok: true };
  }

  @Post('private')
  privateWrite() {
    return { ok: true };
  }

  @Public()
  @Get('public')
  publicRead() {
    return { ok: true };
  }
}

async function loginFixture() {
  const email = `guard-${randomUUID()}@example.com`;
  const hash = await new Argon2PasswordHasher().hash(password);
  await pool.query(
    'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)',
    ['Guard Fixture', email, hash],
  );
  createdEmails.push(email);
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
  });
  const value = (name: string) =>
    response.cookies.find((c) => c.name === name)!.value;
  return { email, at: value('baglu_at'), rt: value('baglu_rt') };
}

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
    controllers: [ProbeController],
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

describe('default deny', () => {
  it('keeps the explicitly public routes open', async () => {
    for (const url of [
      '/api/v1',
      '/api/v1/health',
      '/api/v1/health/ready',
      '/api/v1/probe/public',
    ]) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(200);
    }
  });

  it('rejects missing and invalid credentials on private routes', async () => {
    for (const url of ['/api/v1/probe/private', '/api/v1/auth/me']) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
      expect(
        (
          await app.inject({
            method: 'GET',
            url,
            cookies: { baglu_at: 'garbage' },
          })
        ).statusCode,
      ).toBe(401);
      expect(
        (
          await app.inject({
            method: 'GET',
            url,
            headers: { authorization: 'Bearer garbage' },
          })
        ).statusCode,
      ).toBe(401);
    }
  });
});

describe('authenticated access', () => {
  it('serves /auth/me from the session cookie and from a bearer token', async () => {
    const { email, at } = await loginFixture();
    const byCookie = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { baglu_at: at },
    });
    expect(byCookie.statusCode).toBe(200);
    expect(byCookie.headers['cache-control']).toBe('private, no-store');
    expect(byCookie.json().user).toMatchObject({ email });
    expect(byCookie.body).not.toMatch(/hash|argon2|password/i);

    const byBearer = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${at}` },
    });
    expect(byBearer.statusCode).toBe(200);
  });

  it('stops accepting the token after logout', async () => {
    const { at, rt } = await loginFixture();
    const logout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { origin },
      cookies: { baglu_rt: rt },
    });
    expect(logout.statusCode).toBe(204);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/v1/auth/me',
          cookies: { baglu_at: at },
        })
      ).statusCode,
    ).toBe(401);
  });

  it('requires an allowed Origin for a cookie-authenticated write', async () => {
    const { at } = await loginFixture();
    const write = (headers: Record<string, string>) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/probe/private',
        headers,
        cookies: { baglu_at: at },
      });
    expect((await write({})).statusCode).toBe(403);
    expect((await write({ origin: 'https://evil.example' })).statusCode).toBe(
      403,
    );
    expect((await write({ origin })).statusCode).toBe(201);
  });
});
