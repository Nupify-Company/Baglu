import { type PlatformActor, Harness } from './helpers/harness.js';
import { seedProduct, storeSlug } from './helpers/catalog.js';

let h: Harness;
let ops: PlatformActor;
let slug: string;

beforeAll(async () => {
  h = await Harness.start();
  ops = await h.createPlatformAdmin('metrics');
  const store = await h.createStore('observed');
  const owner = await h.createActor(store, 'OWNER');
  slug = await storeSlug(h, store);
  await seedProduct(h, owner, { name: 'Observed', stock: 2 });
});
afterAll(() => h.stop());

describe('health', () => {
  it('answers liveness and readiness without logging in', async () => {
    const live = await h.anonymous('GET', '/health/live');
    expect(live.statusCode).toBe(200);
    expect(live.json()).toEqual({ status: 'ok' });
    const ready = await h.anonymous('GET', '/health/ready');
    expect(ready.statusCode).toBe(200);
    expect(ready.json()).toMatchObject({ status: 'ok', database: 'connected' });
  });
});

describe('route metrics', () => {
  it('shows rate, errors and p95/p99 latency for the public routes, by template', async () => {
    for (let i = 0; i < 5; i++) {
      expect(
        (await h.anonymous('GET', `/public/stores/${slug}/products`))
          .statusCode,
      ).toBe(200);
    }
    expect(
      (await h.anonymous('GET', '/public/stores/missing-store/products'))
        .statusCode,
    ).toBe(404);
    expect(
      (await h.anonymous('GET', '/public/stores/other-missing')).statusCode,
    ).toBe(404);

    const response = await h.platform(ops, 'GET', '/metrics');
    expect(response.statusCode).toBe(200);
    const { routes, scope, uptimeSeconds } = response.json();
    expect(scope).toBe('public');
    expect(uptimeSeconds).toBeGreaterThanOrEqual(0);
    const products = routes.find((r: { route: string }) =>
      r.route.endsWith('/public/stores/:storeSlug/products'),
    );
    expect(products).toMatchObject({
      requests: 6,
      serverErrors: 0,
      errorRate: 0,
    });
    expect(products.requestsPerMinute).toBeGreaterThan(0);
    expect(products.latencyMs.p99).toBeGreaterThanOrEqual(
      products.latencyMs.p95,
    );
    expect(products.latencyMs.p95).toBeGreaterThanOrEqual(
      products.latencyMs.p50,
    );
    // Only public routes, and only templates: no slug ever shows up.
    expect(
      routes.every((r: { route: string }) => r.route.includes('/public/')),
    ).toBe(true);
    expect(JSON.stringify(routes)).not.toContain(slug);
    expect(JSON.stringify(routes)).not.toContain('missing-store');
  });

  it('can include every route, and leaves health checks out', async () => {
    await h.anonymous('GET', '/health/live');
    const all = (await h.platform(ops, 'GET', '/metrics?scope=all')).json();
    expect(
      all.routes.some((r: { route: string }) => r.route.includes('/platform/')),
    ).toBe(true);
    expect(
      all.routes.some((r: { route: string }) => r.route.includes('/health')),
    ).toBe(false);
    expect(
      (await h.platform(ops, 'GET', '/metrics?scope=nope')).statusCode,
    ).toBe(400);
  });

  it('groups unknown paths together instead of growing without limit', async () => {
    for (const path of ['/nope/1', '/nope/2', '/api/v1/other/3']) {
      await h.app.inject({ method: 'GET', url: path });
    }
    const all = (await h.platform(ops, 'GET', '/metrics?scope=all')).json();
    const unmatched = all.routes.find(
      (r: { route: string }) => r.route === 'unmatched',
    );
    expect(unmatched.requests).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(all.routes)).not.toContain('nope');
  });

  it('is for the platform only', async () => {
    expect((await h.anonymous('GET', '/platform/metrics')).statusCode).toBe(
      401,
    );
  });
});
