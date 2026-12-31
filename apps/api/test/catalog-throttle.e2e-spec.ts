import { Harness } from './helpers/harness.js';
import { storeSlug } from './helpers/catalog.js';

let h: Harness;

beforeAll(async () => {
  process.env.TEST_CATALOG_LIMIT = '4';
  h = await Harness.start();
});
afterAll(async () => {
  delete process.env.TEST_CATALOG_LIMIT;
  await h.stop();
});

it('limits how many catalog reads one address can make per minute', async () => {
  const store = await h.createStore('catalog-throttle');
  const slug = await storeSlug(h, store);
  const codes = [];
  for (let i = 0; i < 6; i++) {
    codes.push(
      (await h.anonymous('GET', `/public/stores/${slug}/categories`))
        .statusCode,
    );
  }
  expect(codes).toEqual([200, 200, 200, 200, 429, 429]);
});

it('does not limit the private panel routes', async () => {
  const store = await h.createStore('catalog-throttle-panel');
  const owner = await h.createActor(store, 'OWNER');
  for (let i = 0; i < 6; i++) {
    expect((await h.call(owner, 'GET', '/catalog/categories')).statusCode).toBe(
      200,
    );
  }
});
