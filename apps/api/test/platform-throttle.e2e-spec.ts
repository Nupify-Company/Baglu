import { Harness, ORIGIN } from './helpers/harness.js';

let h: Harness;

beforeAll(async () => {
  process.env.TEST_PLATFORM_LIMIT = 'tight';
  h = await Harness.start();
});
afterAll(async () => {
  delete process.env.TEST_PLATFORM_LIMIT;
  await h.stop();
});

it('slows down guessing against one platform account', async () => {
  const attempt = (email: string) =>
    h.app.inject({
      method: 'POST',
      url: '/api/v1/platform/auth/login',
      headers: { origin: ORIGIN },
      payload: { email, password: 'wrong-password-here', code: '123456' },
    });
  const codes: number[] = [];
  for (let i = 0; i < 7; i++)
    codes.push((await attempt('target@baglu.test')).statusCode);
  expect(codes).toEqual([401, 401, 401, 401, 401, 429, 429]);
  // Another account from the same address is still served, until the address limit.
  expect((await attempt('other@baglu.test')).statusCode).toBe(401);
});
