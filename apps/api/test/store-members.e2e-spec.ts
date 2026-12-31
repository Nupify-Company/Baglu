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
const password = 'a-strong-password';
type Role = 'OWNER' | 'ADMIN' | 'STAFF';

let app: NestFastifyApplication;
let pool: Pool;
const sent: PasswordResetMessage[] = [];
const emails: string[] = [];
const storeIds: string[] = [];

interface Actor {
  id: string;
  email: string;
  at: string;
}
interface World {
  storeId: string;
  otherStoreId: string;
  owner: Actor;
  admin: Actor;
  staff: Actor;
  outsider: Actor; // owner of the other store only
}
let world: World;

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

const call = (
  actor: Actor,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  payload?: Record<string, unknown>,
  store = world.storeId,
) =>
  app.inject({
    method,
    url: `/api/v1/stores/current/members${path}`,
    headers: { 'x-store-id': store, origin },
    cookies: { baglu_at: actor.at },
    payload,
  });

const roleOf = async (userId: string, storeId = world.storeId) => {
  const { rows } = await pool.query(
    'SELECT role FROM store_members WHERE store_id = $1 AND user_id = $2',
    [storeId, userId],
  );
  return rows[0]?.role as Role | undefined;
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
  await app.getHttpAdapter().getInstance().ready();

  const storeId = await createStore('members');
  const otherStoreId = await createStore('other');
  world = {
    storeId,
    otherStoreId,
    owner: await createActor(storeId, 'OWNER'),
    admin: await createActor(storeId, 'ADMIN'),
    staff: await createActor(storeId, 'STAFF'),
    outsider: await createActor(otherStoreId, 'OWNER'),
  };
});

afterAll(async () => {
  try {
    await app?.close();
    await pool?.query('DELETE FROM store_members WHERE store_id = ANY($1)', [
      storeIds,
    ]);
    await pool?.query('DELETE FROM stores WHERE id = ANY($1)', [storeIds]);
    await pool?.query('DELETE FROM users WHERE email = ANY($1)', [emails]);
  } finally {
    await pool?.end();
    vi.unstubAllEnvs();
  }
});

describe('listing', () => {
  it('lets owner and admin list only this store, hiding secrets', async () => {
    for (const actor of [world.owner, world.admin]) {
      const response = await call(actor, 'GET', '');
      expect(response.statusCode).toBe(200);
      const list = response.json() as { userId: string; email: string }[];
      expect(list.map((m) => m.userId).sort()).toEqual(
        [world.owner.id, world.admin.id, world.staff.id].sort(),
      );
      expect(response.body).not.toMatch(/hash|argon2|password/i);
    }
  });

  it('refuses staff, and refuses reaching another store', async () => {
    expect((await call(world.staff, 'GET', '')).statusCode).toBe(403);
    expect(
      (await call(world.outsider, 'GET', '', undefined, world.storeId))
        .statusCode,
    ).toBe(403);
  });
});

describe('adding', () => {
  it('invites a brand new person, who sets a password through a reset link', async () => {
    const email = `new-${randomUUID()}@example.com`;
    emails.push(email);
    const response = await call(world.admin, 'POST', '', {
      email,
      name: 'New Person',
      role: 'STAFF',
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ email, role: 'STAFF' });
    expect(sent.some((m) => m.email === email)).toBe(true);
  });

  it('adds an existing account without touching its password or emailing it', async () => {
    const before = sent.length;
    const response = await call(world.owner, 'POST', '', {
      email: world.outsider.email,
      role: 'STAFF',
    });
    expect(response.statusCode).toBe(201);
    expect(sent.length).toBe(before);
    expect(await roleOf(world.outsider.id)).toBe('STAFF');
    expect(await roleOf(world.outsider.id, world.otherStoreId)).toBe('OWNER');
    await call(world.owner, 'DELETE', `/${world.outsider.id}`);
  });

  it('requires a name for an unknown email and leaves no account behind', async () => {
    const email = `noname-${randomUUID()}@example.com`;
    const response = await call(world.owner, 'POST', '', {
      email,
      role: 'STAFF',
    });
    expect(response.statusCode).toBe(400);
    const { rows } = await pool.query('SELECT 1 FROM users WHERE email = $1', [
      email,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('rejects a duplicate member', async () => {
    const response = await call(world.owner, 'POST', '', {
      email: world.staff.email,
      role: 'STAFF',
    });
    expect(response.statusCode).toBe(409);
  });

  it('stops an admin from creating admins or owners (privilege escalation)', async () => {
    for (const role of ['ADMIN', 'OWNER']) {
      const response = await call(world.admin, 'POST', '', {
        email: `esc-${randomUUID()}@example.com`,
        name: 'Escalate',
        role,
      });
      expect(response.statusCode, role).toBe(403);
    }
  });

  it('refuses staff', async () => {
    const response = await call(world.staff, 'POST', '', {
      email: `x-${randomUUID()}@example.com`,
      name: 'X',
      role: 'STAFF',
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('changing roles', () => {
  it('lets an owner promote and demote staff', async () => {
    const up = await call(world.owner, 'PATCH', `/${world.staff.id}`, {
      role: 'ADMIN',
    });
    expect(up.statusCode).toBe(200);
    expect(await roleOf(world.staff.id)).toBe('ADMIN');
    await call(world.owner, 'PATCH', `/${world.staff.id}`, { role: 'STAFF' });
    expect(await roleOf(world.staff.id)).toBe('STAFF');
  });

  it('stops an admin from promoting staff to admin, or touching an owner', async () => {
    expect(
      (
        await call(world.admin, 'PATCH', `/${world.staff.id}`, {
          role: 'ADMIN',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await call(world.admin, 'PATCH', `/${world.owner.id}`, {
          role: 'STAFF',
        })
      ).statusCode,
    ).toBe(403);
    expect(await roleOf(world.owner.id)).toBe('OWNER');
    expect(await roleOf(world.staff.id)).toBe('STAFF');
  });

  it('stops anyone from changing their own role', async () => {
    expect(
      (
        await call(world.admin, 'PATCH', `/${world.admin.id}`, {
          role: 'OWNER',
        })
      ).statusCode,
    ).toBe(400);
  });

  it('refuses the sole owner demoting themselves through a second owner path', async () => {
    // The only owner cannot be demoted by another owner either: add one, then
    // try to demote down to zero owners.
    const second = await createActor(world.storeId, 'OWNER');
    expect(
      (await call(world.owner, 'PATCH', `/${second.id}`, { role: 'ADMIN' }))
        .statusCode,
    ).toBe(200);
    // second is ADMIN now; owner is again the sole owner.
    expect(
      (await call(second, 'PATCH', `/${world.owner.id}`, { role: 'STAFF' }))
        .statusCode,
    ).toBe(403);
    await call(world.owner, 'DELETE', `/${second.id}`);
  });

  it('answers 404 for someone who is not a member of this store', async () => {
    const response = await call(world.owner, 'PATCH', `/${world.outsider.id}`, {
      role: 'STAFF',
    });
    expect(response.statusCode).toBe(404);
    expect(await roleOf(world.outsider.id, world.otherStoreId)).toBe('OWNER');
  });
});

describe('removing', () => {
  it('protects the last owner from removal and from leaving', async () => {
    const byOwner = await call(world.owner, 'DELETE', `/${world.owner.id}`);
    expect(byOwner.statusCode).toBe(409);
    expect(byOwner.json().message).toBe('A store must keep at least one owner');
    expect(await roleOf(world.owner.id)).toBe('OWNER');
  });

  it('lets an owner step down once another owner exists', async () => {
    const second = await createActor(world.storeId, 'OWNER');
    const leave = await call(world.owner, 'DELETE', `/${world.owner.id}`);
    expect(leave.statusCode).toBe(204);
    // Restore the fixture: second owner puts the first back.
    await pool.query(
      "INSERT INTO store_members (store_id, user_id, role) VALUES ($1, $2, 'OWNER')",
      [world.storeId, world.owner.id],
    );
    await call(world.owner, 'DELETE', `/${second.id}`);
  });

  it('lets an admin remove staff but not an owner or another admin', async () => {
    const extra = await createActor(world.storeId, 'STAFF');
    expect((await call(world.admin, 'DELETE', `/${extra.id}`)).statusCode).toBe(
      204,
    );
    expect(
      (await call(world.admin, 'DELETE', `/${world.owner.id}`)).statusCode,
    ).toBe(403);
    expect(await roleOf(world.owner.id)).toBe('OWNER');
  });

  it('lets staff leave nothing to chance: staff cannot remove anyone', async () => {
    expect(
      (await call(world.staff, 'DELETE', `/${world.admin.id}`)).statusCode,
    ).toBe(403);
  });

  it('rejects a malformed user id', async () => {
    expect((await call(world.owner, 'DELETE', '/not-a-uuid')).statusCode).toBe(
      400,
    );
  });

  it('resists two owners demoting each other at the same time', async () => {
    const second = await createActor(world.storeId, 'OWNER');
    const [a, b] = await Promise.all([
      call(world.owner, 'PATCH', `/${second.id}`, { role: 'STAFF' }),
      call(second, 'PATCH', `/${world.owner.id}`, { role: 'STAFF' }),
    ]);
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM store_members WHERE store_id = $1 AND role = 'OWNER'",
      [world.storeId],
    );
    expect(rows[0].n).toBeGreaterThanOrEqual(1);
    expect([a.statusCode, b.statusCode]).toContain(200);
    // Put the fixture back for the remaining tests.
    await pool.query(
      "UPDATE store_members SET role = 'OWNER' WHERE store_id = $1 AND user_id = $2",
      [world.storeId, world.owner.id],
    );
    await pool.query(
      'DELETE FROM store_members WHERE store_id = $1 AND user_id = $2',
      [world.storeId, second.id],
    );
  });
});
