import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { adminNavigation, isRouteActive, routes } from '../src/config/navigation.ts';

test('cada destino tem uma página e apenas um item ativo', () => {
  const keys = [...adminNavigation.primary, ...adminNavigation.secondary, 'profile'];
  assert.deepEqual(keys.toSorted(), Object.keys(routes).toSorted());
  for (const key of keys) {
    const { href } = routes[key];
    assert.ok(
      existsSync(
        new URL(`../src/app/(dashboard)${href === '/' ? '' : href}/page.tsx`, import.meta.url),
      ),
      href,
    );
    assert.deepEqual(
      keys.filter((k) => isRouteActive(href, routes[k])),
      [key],
    );
  }
});

test('a rota raiz é exata e as subseções respeitam o limite de segmento', () => {
  assert.equal(isRouteActive('/products/42/edit', routes.products), true);
  assert.equal(isRouteActive('/products/', routes.products), true);
  assert.equal(isRouteActive('/products-other', routes.products), false);
  assert.equal(isRouteActive('/products/42', routes.overview), false);
  assert.equal(isRouteActive('/unknown', routes.overview), false);
});
