import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loginDestination, routes } from '../src/config/navigation.ts';
import { loginError, validateLogin } from '../src/lib/login.ts';
import { singleFlight } from '../src/lib/single-flight.ts';

test('login valida o formato do e-mail sem impor regras de cadastro à senha', () => {
  for (const value of ['', 'nome', 'a@b', 'a..b@example.org', 'a'.repeat(245) + '@example.org']) {
    assert.ok(validateLogin(value, 'x').email);
  }
  const email = 'nome+admin@example.org';
  assert.ok(validateLogin(email, '').password);
  for (const password of ['x', ' ', '🔐'.repeat(128)]) {
    assert.deepEqual(validateLogin(email, password), { email: undefined, password: undefined });
  }
  assert.ok(validateLogin(email, '🔐'.repeat(129)).password);
});

test('mensagens distinguem limitação, credenciais e falha de serviço', () => {
  assert.match(loginError(401), /inválidos/);
  assert.match(loginError(429), /Aguarde/);
  assert.match(loginError(403), /recusado/);
  assert.equal(loginError(503), loginError(0));
});

test('o retorno do login aceita somente destinos cadastrados no painel', () => {
  for (const { href } of Object.values(routes)) assert.equal(loginDestination(href), href);
  for (const path of [
    '//example.org',
    '/login',
    'https://example.org',
    '/\\example.org',
    ['/profile'],
    undefined,
  ]) {
    assert.equal(loginDestination(path), '/');
  }
});

test('requisições simultâneas compartilham trabalho e liberam a fila após falha ou sucesso', async () => {
  let count = 0;
  const run = singleFlight(async () => {
    if (++count === 1) throw new Error('offline');
    return count;
  });
  const first = run();
  assert.equal(first, run());
  await assert.rejects(first, /offline/);
  assert.deepEqual(await Promise.all([run(), run(), run()]), [2, 2, 2]);
  assert.equal(await run(), 3);
});
