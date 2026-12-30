import assert from 'node:assert/strict';
import { test } from 'node:test';
import { routes } from '../src/config/navigation.ts';

const origin = process.env.ADMIN_TEST_ORIGIN ?? 'http://localhost:3001';
const api =
  origin + '/' + (process.env.API_PREFIX ?? 'api') + '/v' + (process.env.API_VERSION ?? '1');
const email = process.env.ADMIN_TEST_EMAIL;
const password = process.env.ADMIN_TEST_PASSWORD;

test('login, páginas privadas, rotação, CSRF e revogação na API real', async () => {
  assert.ok(
    email && password,
    'Defina ADMIN_TEST_EMAIL e ADMIN_TEST_PASSWORD de uma conta de teste.',
  );
  assert.match(origin, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
  const post = (endpoint, cookie = '', body, source = origin) =>
    fetch(api + '/auth/' + endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { origin: source, cookie, ...(body && { 'Content-Type': 'application/json' }) },
      body,
    });
  const me = (cookie) => fetch(api + '/auth/me', { headers: { cookie } });
  function pair(response) {
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie();
    return ['baglu_at', 'baglu_rt'].map((name, index) => {
      const raw = cookies.find((line) => line.startsWith(name + '='));
      assert.ok(raw && /; HttpOnly/i.test(raw) && /; SameSite=Lax/i.test(raw));
      const path = index ? new URL(api).pathname + '/auth' : '/';
      assert.ok(raw.split('; ').includes('Path=' + path));
      return raw.split(';')[0];
    });
  }

  const page = await fetch(origin + '/login');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<input[^>]*type="password"[^>]*>/);
  assert.ok(html.includes('aria-label="Mostrar senha"'));
  const [access, refresh] = pair(await post('login', '', JSON.stringify({ email, password })));
  let active = refresh;
  try {
    const identity = await me(access);
    assert.equal(identity.status, 200);
    assert.match(identity.headers.get('cache-control'), /no-store/);
    for (const { href } of Object.values(routes)) {
      const render = (cookie) =>
        fetch(origin + href, { headers: { cookie } }).then((r) => r.text());
      const authenticated = await render(access);
      assert.ok(authenticated.includes('Conta de ') && authenticated.includes('<h1'), href);
      const anonymous = await render('');
      assert.ok(!anonymous.includes('Conta de ') && !anonymous.includes(email), href);
      assert.ok(anonymous.includes('Verificando sessão') && !anonymous.includes('<h1'), href);
    }
    assert.equal((await post('refresh', refresh, undefined, 'https://example.org')).status, 403);
    const [nextAccess, nextRefresh] = pair(await post('refresh', refresh));
    active = nextRefresh;
    assert.equal((await me(access)).status, 401);
    assert.equal((await me(nextAccess)).status, 200);
    assert.equal((await post('logout', active)).status, 204);
    active = '';
    assert.equal((await me(nextAccess)).status, 401);
    const revoked = await fetch(origin + '/', { headers: { cookie: nextAccess } });
    assert.equal(revoked.status, 200);
    assert.doesNotMatch(await revoked.text(), /Conta de |<h1/);
    assert.equal((await post('refresh', nextRefresh)).status, 401);
  } finally {
    if (active) await post('logout', active);
  }
});
