import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { LightMyRequestResponse } from 'fastify';
import type { Pool } from 'pg';
import { configureApp } from '../../src/configure-app.js';
import { Argon2PasswordHasher } from '../../src/modules/auth/argon2-password-hasher.js';
import { PlatformAuthService } from '../../src/modules/platform/platform-auth.service.js';
import { codeFor, stepAt } from '../../src/modules/platform/totp.js';
import { openTestDatabase } from '../test-database.js';

export const ORIGIN = 'http://localhost:3001';
export const PASSWORD = 'a-strong-password';
export type Role = 'OWNER' | 'ADMIN' | 'STAFF';

export interface Actor {
  id: string;
  email: string;
  at: string;
  storeId: string;
}

export interface PlatformActor {
  id: string;
  email: string;
  password: string;
  secret: string;
  cookie: string;
}

/**
 * Boots the real application against the isolated test database and tracks
 * everything it creates so cleanup removes only that data.
 */
export class Harness {
  readonly storeIds: string[] = [];
  readonly emails: string[] = [];
  readonly platformEmails: string[] = [];
  private lastStep = 0;
  private constructor(
    readonly app: NestFastifyApplication,
    readonly pool: Pool,
  ) {}

  static async start(
    customize?: (builder: TestingModuleBuilder) => TestingModuleBuilder,
  ): Promise<Harness> {
    const pool = await openTestDatabase();
    vi.stubEnv('DATABASE_URL', pool.options.connectionString as string);
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('API_PREFIX', 'api');
    vi.stubEnv('API_VERSION', '1');
    vi.stubEnv('CORS_ORIGINS', ORIGIN);
    vi.stubEnv('PLATFORM_MFA_KEY', randomBytes(32).toString('base64'));
    vi.stubEnv('STORAGE_LOCAL_DIR', mkdtempSync(join(tmpdir(), 'baglu-test-')));
    vi.stubEnv('STORAGE_PUBLIC_URL', 'http://media.test');
    vi.stubEnv(
      'ORDER_RATE_LIMIT_PER_MINUTE',
      process.env.TEST_ORDER_LIMIT ?? '10000',
    );
    const { AppModule } = await import('../../src/app.module.js');
    let builder = Test.createTestingModule({ imports: [AppModule] });
    if (customize) builder = customize(builder);
    const fixture = await builder.compile();
    const app = fixture.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await configureApp(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    return new Harness(app, pool);
  }

  async createStore(label = 'store', type = 'PERFUME'): Promise<string> {
    const {
      rows: [row],
    } = await this.pool.query(
      'INSERT INTO stores (name, slug, store_type) VALUES ($1, $2, $3) RETURNING id',
      [label, `${label}-${randomUUID()}`, type],
    );
    this.storeIds.push(row.id);
    return row.id as string;
  }

  async createActor(storeId: string, role: Role): Promise<Actor> {
    const email = `${role.toLowerCase()}-${randomUUID()}@example.com`;
    const hash = await new Argon2PasswordHasher().hash(PASSWORD);
    const {
      rows: [user],
    } = await this.pool.query(
      'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id',
      [role, email, hash],
    );
    this.emails.push(email);
    await this.pool.query(
      'INSERT INTO store_members (store_id, user_id, role) VALUES ($1, $2, $3)',
      [storeId, user.id, role],
    );
    const login = await this.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: PASSWORD },
    });
    return {
      id: user.id,
      email,
      at: login.cookies.find((c) => c.name === 'baglu_at')!.value,
      storeId,
    };
  }

  /** Authenticated request scoped to the actor's store (override with `store`). */
  call(
    actor: Actor,
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    path: string,
    payload?: unknown,
    store: string = actor.storeId,
  ): Promise<LightMyRequestResponse> {
    return this.app.inject({
      method,
      url: `/api/v1${path}`,
      headers: { 'x-store-id': store, origin: ORIGIN },
      cookies: { baglu_at: actor.at },
      payload: payload as Record<string, unknown> | undefined,
    });
  }

  anonymous(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    payload?: unknown,
  ): Promise<LightMyRequestResponse> {
    return this.app.inject({
      method,
      url: `/api/v1${path}`,
      payload: payload as Record<string, unknown> | undefined,
    });
  }

  /**
   * An authenticator code nobody has used yet. Each call moves the clock to
   * the next 30 second step, because a code works only once.
   */
  nextCode(secret: string): string {
    vi.useFakeTimers({ toFake: ['Date'] });
    const step = Math.max(stepAt(Date.now()), this.lastStep + 1);
    if (step > stepAt(Date.now())) vi.setSystemTime(step * 30_000 + 1_000);
    this.lastStep = step;
    return codeFor(secret, step);
  }

  /** Creates a platform admin through the real enrollment flow and logs in. */
  async createPlatformAdmin(label = 'ops'): Promise<PlatformActor> {
    const email = `${label}-${randomUUID()}@baglu.test`;
    const password = 'a-long-platform-password';
    const { token } = await this.app
      .get(PlatformAuthService)
      .createAdmin(email, `Ops ${label}`);
    this.platformEmails.push(email);
    const post = (path: string, payload: unknown) =>
      this.app.inject({
        method: 'POST',
        url: `/api/v1/platform/auth/${path}`,
        headers: { origin: ORIGIN },
        payload: payload as Record<string, unknown>,
      });
    const enrolled = await post('enroll', { email, token, password });
    const secret = enrolled.json().secret as string;
    await post('enroll/confirm', {
      email,
      password,
      code: this.nextCode(secret),
    });
    const login = await post('login', {
      email,
      password,
      code: this.nextCode(secret),
    });
    const {
      rows: [row],
    } = await this.pool.query(
      'SELECT id FROM platform_admins WHERE email = $1',
      [email],
    );
    return {
      id: row.id,
      email,
      password,
      secret,
      cookie: login.cookies.find((c) => c.name === 'baglu_pt')!.value,
    };
  }

  platform(
    admin: Pick<PlatformActor, 'cookie'>,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    payload?: unknown,
  ): Promise<LightMyRequestResponse> {
    return this.app.inject({
      method,
      url: `/api/v1/platform${path}`,
      headers: { origin: ORIGIN },
      cookies: { baglu_pt: admin.cookie },
      payload: payload as Record<string, unknown> | undefined,
    });
  }

  async stop(): Promise<void> {
    try {
      vi.useRealTimers();
      await this.app?.close();
      // Deleting stores cascades nothing, so children go first.
      for (const table of [
        'order_status_history',
        'order_items',
        'orders',
        'coupons',
        'store_order_counters',
        'inventory_movements',
        'variant_options',
        'product_images',
        'product_categories',
        'product_option_values',
        'product_option_groups',
        'product_variants',
        'products',
        'categories',
        'store_banners',
        'store_settings',
        'store_members',
      ]) {
        await this.pool.query(`DELETE FROM ${table} WHERE store_id = ANY($1)`, [
          this.storeIds,
        ]);
      }
      await this.pool.query(
        'DELETE FROM platform_impersonations WHERE store_id = ANY($1)',
        [this.storeIds],
      );
      await this.pool.query(
        'DELETE FROM platform_sessions WHERE admin_id IN (SELECT id FROM platform_admins WHERE email = ANY($1))',
        [this.platformEmails],
      );
      await this.pool.query(
        'DELETE FROM platform_admins WHERE email = ANY($1)',
        [this.platformEmails],
      );
      await this.pool.query('DELETE FROM stores WHERE id = ANY($1)', [
        this.storeIds,
      ]);
      await this.pool.query('DELETE FROM users WHERE email = ANY($1)', [
        this.emails,
      ]);
    } finally {
      await this.pool.end();
      vi.unstubAllEnvs();
    }
  }
}
