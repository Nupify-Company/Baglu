import { Harness } from './helpers/harness.js';
import { seedProduct, storeSlug } from './helpers/catalog.js';

let h: Harness;

beforeAll(async () => {
  process.env.TEST_ORDER_LIMIT = '3';
  h = await Harness.start();
});
afterAll(async () => {
  delete process.env.TEST_ORDER_LIMIT;
  await h.stop();
});

it('limits how many orders one address can place per minute', async () => {
  const store = await h.createStore('throttle');
  const owner = await h.createActor(store, 'OWNER');
  const slug = await storeSlug(h, store);
  const product = await seedProduct(h, owner, { name: 'Throttled', stock: 50 });
  const order = () =>
    h.anonymous('POST', `/public/stores/${slug}/orders`, {
      customerName: 'Maria',
      customerPhone: '11988887777',
      items: [{ variantId: product.variants[0]!.id, quantity: 1 }],
    });
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await order()).statusCode);
  expect(codes).toEqual([201, 201, 201, 429, 429]);
});
