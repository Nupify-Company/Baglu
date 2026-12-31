import { type Actor, Harness, ORIGIN } from './helpers/harness.js';
import { PlatformAuthService } from '../src/modules/platform/platform-auth.service.js';

let h: Harness;
let owner: Actor;

beforeAll(async () => {
  h = await Harness.start();
  owner = await h.createActor(await h.createStore('plat-auth'), 'OWNER');
});
afterAll(() => h.stop());

const post = (
  path: string,
  payload: unknown,
  origin: string | undefined = ORIGIN,
) =>
  h.app.inject({
    method: 'POST',
    url: `/api/v1/platform/auth/${path}`,
    headers: origin ? { origin } : {},
    payload: payload as Record<string, unknown>,
  });

async function invited(label: string) {
  const email = `${label}-${Date.now()}@baglu.test`;
  const { token } = await h.app
    .get(PlatformAuthService)
    .createAdmin(email, 'Test Admin');
  h.platformEmails.push(email);
  return { email, token, password: 'a-long-platform-password' };
}

describe('enrollment', () => {
  it('needs the one-time token, a long password and a working authenticator', async () => {
    const admin = await invited('enroll');
    expect(
      (await post('enroll', { ...admin, token: 'x'.repeat(43) })).statusCode,
    ).toBe(401);
    expect(
      (await post('enroll', { ...admin, password: 'short' })).statusCode,
    ).toBe(400);
    const enrolled = await post('enroll', admin);
    expect(enrolled.statusCode).toBe(200);
    expect(enrolled.json().otpauthUri).toContain('otpauth://totp/Baglu:');
    expect(enrolled.json().otpauthUri).toContain(
      `secret=${enrolled.json().secret}`,
    );
    // The token works once.
    expect((await post('enroll', admin)).statusCode).toBe(401);
    // No session before the authenticator is confirmed.
    const secret = enrolled.json().secret as string;
    expect(
      (
        await post('login', {
          email: admin.email,
          password: admin.password,
          code: h.nextCode(secret),
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await post('enroll/confirm', {
          email: admin.email,
          password: admin.password,
          code: '000000',
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await post('enroll/confirm', {
          email: admin.email,
          password: 'wrong-password-here',
          code: h.nextCode(secret),
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await post('enroll/confirm', {
          email: admin.email,
          password: admin.password,
          code: h.nextCode(secret),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await post('login', {
          email: admin.email,
          password: admin.password,
          code: h.nextCode(secret),
        })
      ).statusCode,
    ).toBe(200);
  });

  it('refuses an expired token', async () => {
    const admin = await invited('expired');
    await h.pool.query(
      "UPDATE platform_admins SET enrollment_expires_at = now() - interval '1 minute' WHERE email = $1",
      [admin.email],
    );
    expect((await post('enroll', admin)).statusCode).toBe(401);
  });

  it('stores the token and the secret in a form that cannot be read back', async () => {
    const admin = await invited('stored');
    await post('enroll', admin);
    const { rows } = await h.pool.query(
      'SELECT enrollment_token_hash, mfa_secret_encrypted, password_hash FROM platform_admins WHERE email = $1',
      [admin.email],
    );
    expect(rows[0].enrollment_token_hash).toBeNull();
    expect(rows[0].mfa_secret_encrypted).toMatch(/^v1\./);
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    const fresh = await invited('stored2');
    const { rows: pending } = await h.pool.query(
      'SELECT enrollment_token_hash FROM platform_admins WHERE email = $1',
      [fresh.email],
    );
    expect(pending[0].enrollment_token_hash).not.toContain(fresh.token);
  });

  it('can issue a new token for an account not enrolled yet, but not for an enrolled one', async () => {
    const pending = await invited('reissue');
    const { token } = await h.app
      .get(PlatformAuthService)
      .reissueEnrollment(pending.email);
    expect(
      (await post('enroll', { ...pending, token: pending.token })).statusCode,
    ).toBe(401);
    expect((await post('enroll', { ...pending, token })).statusCode).toBe(200);
    const done = await h.createPlatformAdmin('reissue-done');
    await expect(
      h.app.get(PlatformAuthService).reissueEnrollment(done.email),
    ).rejects.toThrow();
  });
});

describe('login', () => {
  it('needs the password and a fresh code, and says nothing about which was wrong', async () => {
    const admin = await h.createPlatformAdmin('login');
    const bodies = new Set<string>();
    for (const attempt of [
      {
        email: admin.email,
        password: 'wrong-password-here',
        code: h.nextCode(admin.secret),
      },
      { email: admin.email, password: admin.password, code: '123456' },
      {
        email: 'nobody@baglu.test',
        password: admin.password,
        code: h.nextCode(admin.secret),
      },
    ]) {
      const response = await post('login', attempt);
      expect(response.statusCode).toBe(401);
      bodies.add(response.body);
    }
    expect(bodies.size).toBe(1);
    const ok = await post('login', {
      email: admin.email,
      password: admin.password,
      code: h.nextCode(admin.secret),
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().admin.email).toBe(admin.email);
    expect(ok.body).not.toMatch(/hash|secret|password/i);
    const cookie = ok.headers['set-cookie'] as string;
    expect(cookie).toMatch(/baglu_pt=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
  });

  it('accepts each code only once', async () => {
    const admin = await h.createPlatformAdmin('replay');
    const code = h.nextCode(admin.secret);
    expect(
      (
        await post('login', {
          email: admin.email,
          password: admin.password,
          code,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await post('login', {
          email: admin.email,
          password: admin.password,
          code,
        })
      ).statusCode,
    ).toBe(401);
  });

  it('does not use up a code on a wrong password', async () => {
    const admin = await h.createPlatformAdmin('keep-code');
    const code = h.nextCode(admin.secret);
    expect(
      (
        await post('login', {
          email: admin.email,
          password: 'wrong-password-here',
          code,
        })
      ).statusCode,
    ).toBe(401);
    expect(
      (
        await post('login', {
          email: admin.email,
          password: admin.password,
          code,
        })
      ).statusCode,
    ).toBe(200);
  });

  it('refuses a deactivated account, and malformed input', async () => {
    const admin = await h.createPlatformAdmin('inactive');
    await h.pool.query(
      'UPDATE platform_admins SET is_active = false WHERE id = $1',
      [admin.id],
    );
    expect(
      (
        await post('login', {
          email: admin.email,
          password: admin.password,
          code: h.nextCode(admin.secret),
        })
      ).statusCode,
    ).toBe(401);
    expect((await h.platform(admin, 'GET', '/auth/me')).statusCode).toBe(401);
    for (const body of [
      {},
      { email: 'x', password: 'y', code: '123456' },
      { email: admin.email, password: admin.password, code: '12345' },
      { email: admin.email, password: admin.password, code: 'abcdef' },
    ]) {
      expect((await post('login', body)).statusCode).toBe(400);
    }
  });

  it('requires an allowed origin', async () => {
    const admin = await h.createPlatformAdmin('origin');
    const attempt = {
      email: admin.email,
      password: admin.password,
      code: h.nextCode(admin.secret),
    };
    expect(
      (await post('login', attempt, 'https://evil.example')).statusCode,
    ).toBe(403);
  });
});

describe('the session', () => {
  it('opens /me, closes with logout, and expires when idle or past its limit', async () => {
    const admin = await h.createPlatformAdmin('session');
    expect((await h.platform(admin, 'GET', '/auth/me')).json().email).toBe(
      admin.email,
    );
    expect(
      (await h.app.inject({ method: 'GET', url: '/api/v1/platform/auth/me' }))
        .statusCode,
    ).toBe(401);
    expect(
      (await h.platform({ cookie: 'not-a-session' }, 'GET', '/auth/me'))
        .statusCode,
    ).toBe(401);

    await h.pool.query(
      "UPDATE platform_sessions SET idle_expires_at = now() - interval '1 second' WHERE admin_id = $1",
      [admin.id],
    );
    expect((await h.platform(admin, 'GET', '/auth/me')).statusCode).toBe(401);

    const second = await h.createPlatformAdmin('session2');
    await h.pool.query(
      "UPDATE platform_sessions SET absolute_expires_at = now() - interval '1 second' WHERE admin_id = $1",
      [second.id],
    );
    expect((await h.platform(second, 'GET', '/auth/me')).statusCode).toBe(401);

    const third = await h.createPlatformAdmin('session3');
    expect((await h.platform(third, 'POST', '/auth/logout')).statusCode).toBe(
      204,
    );
    expect((await h.platform(third, 'GET', '/auth/me')).statusCode).toBe(401);
  });

  it('is not accepted as a store user, and a store user is not accepted as platform', async () => {
    const admin = await h.createPlatformAdmin('separate');
    const asStore = await h.app.inject({
      method: 'GET',
      url: '/api/v1/catalog/categories',
      headers: { 'x-store-id': owner.storeId },
      cookies: { baglu_at: admin.cookie },
    });
    expect(asStore.statusCode).toBe(401);
    expect(
      (await h.platform({ cookie: owner.at }, 'GET', '/stores')).statusCode,
    ).toBe(401);
    expect(
      (
        await h.app.inject({
          method: 'GET',
          url: '/api/v1/platform/stores',
          headers: { authorization: `Bearer ${owner.at}` },
        })
      ).statusCode,
    ).toBe(401);
  });

  it('refuses state changes without an allowed origin', async () => {
    const admin = await h.createPlatformAdmin('csrf');
    const response = await h.app.inject({
      method: 'POST',
      url: '/api/v1/platform/auth/logout',
      headers: { origin: 'https://evil.example' },
      cookies: { baglu_pt: admin.cookie },
    });
    expect(response.statusCode).toBe(403);
    expect((await h.platform(admin, 'GET', '/auth/me')).statusCode).toBe(200);
  });
});
