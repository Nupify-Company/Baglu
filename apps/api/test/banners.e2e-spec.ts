import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { type Actor, Harness } from './helpers/harness.js';
import { storeSlug } from './helpers/catalog.js';
import { PNG, sendImage } from './helpers/multipart.js';

let h: Harness;
let owner: Actor;
let admin: Actor;
let staff: Actor;
let other: Actor;
let slug: string;
let root: string;

beforeAll(async () => {
  h = await Harness.start();
  root = process.env.STORAGE_LOCAL_DIR!;
  const store = await h.createStore('banners');
  const otherStore = await h.createStore('banners-other');
  owner = await h.createActor(store, 'OWNER');
  admin = await h.createActor(store, 'ADMIN');
  staff = await h.createActor(store, 'STAFF');
  other = await h.createActor(otherStore, 'OWNER');
  slug = await storeSlug(h, store);
});
afterAll(() => h.stop());

interface BannerJson {
  id: string;
  title: string | null;
  imageUrl: string;
  targetUrl: string | null;
  position: number;
  isActive: boolean;
}
const list = async (actor = owner) =>
  (await h.call(actor, 'GET', '/banners')).json() as BannerJson[];
const add = (fields: Record<string, string> = {}, actor = owner) =>
  sendImage(h, actor, 'POST', '/banners', PNG, fields);
const fileOf = (banner: BannerJson) =>
  join(root, banner.imageUrl.split('media.test/')[1]!);

describe('creating', () => {
  it('stores the image, validates the link and appends in order', async () => {
    const first = await add({
      title: 'Sale',
      targetUrl: 'https://shop.test/sale',
    });
    expect(first.statusCode).toBe(201);
    const banner = first.json<BannerJson>();
    expect(banner).toMatchObject({
      title: 'Sale',
      targetUrl: 'https://shop.test/sale',
      position: 0,
      isActive: true,
    });
    expect(existsSync(fileOf(banner))).toBe(true);
    expect((await add()).json<BannerJson>().position).toBe(1);
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,x',
    'ftp://x.test',
    'not a url',
  ])('rejects the link %s', async (targetUrl) => {
    expect((await add({ targetUrl })).statusCode).toBe(400);
  });

  it('rejects a file that is not an image', async () => {
    const response = await sendImage(
      h,
      owner,
      'POST',
      '/banners',
      Buffer.from('<svg onload=alert(1)>'),
    );
    expect(response.statusCode).toBe(415);
  });

  it('rejects a request without a file', async () => {
    const response = await h.call(owner, 'POST', '/banners', {});
    expect(response.statusCode).toBe(400);
  });
});

describe('editing', () => {
  it('changes text, hides and shows, and clears with null', async () => {
    const [banner] = await list();
    const hidden = await h.call(owner, 'PATCH', `/banners/${banner!.id}`, {
      title: 'New',
      isActive: false,
      targetUrl: null,
    });
    expect(hidden.json()).toMatchObject({
      title: 'New',
      isActive: false,
      targetUrl: null,
    });
    const bad = await h.call(owner, 'PATCH', `/banners/${banner!.id}`, {
      targetUrl: 'javascript:alert(1)',
    });
    expect(bad.statusCode).toBe(400);
  });

  it('shows only visible banners, in order, on the storefront', async () => {
    const [hiddenOne, visible] = await list();
    expect(hiddenOne!.isActive).toBe(false);
    const store = await h.anonymous('GET', `/public/stores/${slug}`);
    const titles = store
      .json()
      .banners.map((b: { imageUrl: string }) => b.imageUrl);
    expect(titles).toEqual([visible!.imageUrl]);
  });

  it('replaces the image and removes the old file', async () => {
    const [banner] = await list();
    const before = fileOf(banner!);
    const response = await sendImage(
      h,
      owner,
      'PUT',
      `/banners/${banner!.id}/image`,
    );
    expect(response.statusCode).toBe(200);
    const after = response.json<BannerJson>();
    expect(after.imageUrl).not.toBe(banner!.imageUrl);
    expect(existsSync(before)).toBe(false);
    expect(existsSync(fileOf(after))).toBe(true);
  });
});

describe('ordering and removing', () => {
  it('reorders only with every banner exactly once', async () => {
    const banners = await list();
    const ids = banners.map((b) => b.id);
    expect(
      (
        await h.call(owner, 'PUT', '/banners/order', {
          bannerIds: ids.slice(1),
        })
      ).statusCode,
    ).toBe(400);
    const reversed = [...ids].reverse();
    const response = await h.call(owner, 'PUT', '/banners/order', {
      bannerIds: reversed,
    });
    expect(response.json<BannerJson[]>().map((b) => b.id)).toEqual(reversed);
  });

  it('deletes the banner and its file, and keeps positions without gaps', async () => {
    const [first, second] = await list();
    expect(
      (await h.call(owner, 'DELETE', `/banners/${first!.id}`)).statusCode,
    ).toBe(204);
    expect(existsSync(fileOf(first!))).toBe(false);
    const rest = await list();
    expect(rest.map((b) => b.position)).toEqual([0]);
    expect(rest[0]!.id).toBe(second!.id);
  });

  it('allows at most ten banners', async () => {
    const have = (await list()).length;
    for (let i = have; i < 10; i++) expect((await add()).statusCode).toBe(201);
    expect((await add()).statusCode).toBe(409);
  });
});

describe('access', () => {
  it('lets staff read but not change', async () => {
    expect((await h.call(staff, 'GET', '/banners')).statusCode).toBe(200);
    expect((await add({}, staff)).statusCode).toBe(403);
    const [banner] = await list();
    expect(
      (await h.call(staff, 'PATCH', `/banners/${banner!.id}`, { title: 'x' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await h.call(staff, 'DELETE', `/banners/${banner!.id}`)).statusCode,
    ).toBe(403);
  });

  it('lets an admin change them', async () => {
    const [banner] = await list();
    expect(
      (
        await h.call(admin, 'PATCH', `/banners/${banner!.id}`, {
          title: 'Admin',
        })
      ).statusCode,
    ).toBe(200);
  });

  it("never touches another store's banners", async () => {
    const [banner] = await list();
    expect((await list(other)).length).toBe(0);
    expect(
      (await h.call(other, 'PATCH', `/banners/${banner!.id}`, { title: 'x' }))
        .statusCode,
    ).toBe(404);
    expect(
      (await h.call(other, 'DELETE', `/banners/${banner!.id}`)).statusCode,
    ).toBe(404);
    expect(
      (
        await h.call(other, 'PUT', '/banners/order', {
          bannerIds: [banner!.id],
        })
      ).statusCode,
    ).toBe(400);
  });

  it('refuses anonymous callers', async () => {
    expect((await h.anonymous('GET', '/banners')).statusCode).toBe(401);
  });
});
