import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { type Actor, Harness } from './helpers/harness.js';
import { PNG, sendImage } from './helpers/multipart.js';

let h: Harness;
let owner: Actor;
let staff: Actor;
let root: string;

beforeAll(async () => {
  h = await Harness.start();
  root = process.env.STORAGE_LOCAL_DIR!;
  const store = await h.createStore('branding');
  owner = await h.createActor(store, 'OWNER');
  staff = await h.createActor(store, 'STAFF');
});
afterAll(() => h.stop());

const fileOf = (url: string) => join(root, url.split('media.test/')[1]!);

it.each([
  ['logo', 'logoUrl'],
  ['favicon', 'faviconUrl'],
] as const)('uploads, replaces and removes the %s', async (asset, field) => {
  const first = await sendImage(h, owner, 'PUT', `/settings/${asset}`);
  expect(first.statusCode).toBe(200);
  const url = first.json()[field] as string;
  expect(url).toContain(`/branding/${asset}-`);
  expect(existsSync(fileOf(url))).toBe(true);

  const second = await sendImage(h, owner, 'PUT', `/settings/${asset}`);
  const next = second.json()[field] as string;
  expect(next).not.toBe(url);
  expect(existsSync(fileOf(url))).toBe(false);
  expect(existsSync(fileOf(next))).toBe(true);

  const removed = await h.call(owner, 'DELETE', `/settings/${asset}`);
  expect(removed.statusCode).toBe(200);
  expect(removed.json()[field]).toBeNull();
  expect(existsSync(fileOf(next))).toBe(false);
});

it('keeps a linked logo that the store does not host', async () => {
  await h.call(owner, 'PATCH', '/settings', {
    logoUrl: 'https://cdn.test/l.png',
  });
  const response = await sendImage(h, owner, 'PUT', '/settings/logo');
  expect(response.statusCode).toBe(200);
  expect(response.json().logoUrl).toContain('/branding/logo-');
});

it('rejects files that are not images and unknown assets', async () => {
  expect(
    (await sendImage(h, owner, 'PUT', '/settings/logo', Buffer.from('GIF89a')))
      .statusCode,
  ).toBe(415);
  expect(
    (await sendImage(h, owner, 'PUT', '/settings/banner')).statusCode,
  ).toBe(400);
});

it('is for owners and admins only', async () => {
  expect(
    (await sendImage(h, staff, 'PUT', '/settings/logo', PNG)).statusCode,
  ).toBe(403);
  expect((await h.call(staff, 'DELETE', '/settings/logo')).statusCode).toBe(
    403,
  );
  expect((await h.anonymous('DELETE', '/settings/logo')).statusCode).toBe(401);
});
