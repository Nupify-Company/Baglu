import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Actor, Harness, ORIGIN } from './helpers/harness.js';

let h: Harness;
let storeA: string;
let owner: Actor;
let staff: Actor;
let ownerB: Actor;
let root: string;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(32),
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x20, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(32),
]);

beforeAll(async () => {
  h = await Harness.start();
  root = process.env.STORAGE_LOCAL_DIR!;
  storeA = await h.createStore('img-a');
  const storeB = await h.createStore('img-b');
  owner = await h.createActor(storeA, 'OWNER');
  staff = await h.createActor(storeA, 'STAFF');
  ownerB = await h.createActor(storeB, 'OWNER');
});
afterAll(() => h.stop());

const newProduct = async (actor = owner) =>
  (
    await h.call(actor, 'POST', '/catalog/products', {
      name: `I ${randomUUID().slice(0, 8)}`,
      priceCents: 1,
    })
  ).json().id as string;

function multipart(
  parts: {
    name: string;
    value: string | Buffer;
    filename?: string;
    type?: string;
  }[],
) {
  const boundary = `----t${randomUUID()}`;
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const disposition =
      `Content-Disposition: form-data; name="${part.name}"` +
      (part.filename ? `; filename="${part.filename}"` : '');
    const type = part.type ? `\r\nContent-Type: ${part.type}` : '';
    chunks.push(Buffer.from(`--${boundary}\r\n${disposition}${type}\r\n\r\n`));
    chunks.push(
      Buffer.isBuffer(part.value) ? part.value : Buffer.from(part.value),
    );
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return {
    body: Buffer.concat(chunks),
    type: `multipart/form-data; boundary=${boundary}`,
  };
}

const upload = (
  productId: string,
  file: Buffer,
  options: { filename?: string; actor?: Actor; altText?: string } = {},
) => {
  const actor = options.actor ?? owner;
  const { body, type } = multipart([
    ...(options.altText ? [{ name: 'altText', value: options.altText }] : []),
    {
      name: 'file',
      value: file,
      filename: options.filename ?? 'a.png',
      type: 'image/png',
    },
  ]);
  return h.app.inject({
    method: 'POST',
    url: `/api/v1/catalog/products/${productId}/images`,
    headers: {
      'x-store-id': actor.storeId,
      origin: ORIGIN,
      'content-type': type,
    },
    cookies: { baglu_at: actor.at },
    payload: body,
  });
};
const files = (productId: string, store = storeA) => {
  const dir = join(root, 'stores', store, 'products', productId);
  return existsSync(dir) ? readdirSync(dir) : [];
};
const list = async (productId: string, actor = owner) =>
  (
    await h.call(actor, 'GET', `/catalog/products/${productId}/images`)
  ).json() as {
    id: string;
    isPrimary: boolean;
    position: number;
    altText: string | null;
  }[];

describe('uploading', () => {
  it('stores each accepted format under a key owned by the store and product', async () => {
    const productId = await newProduct();
    for (const [file, ext] of [
      [PNG, 'png'],
      [JPEG, 'jpg'],
      [WEBP, 'webp'],
    ] as const) {
      const response = await upload(productId, file, { altText: `alt ${ext}` });
      expect(response.statusCode, ext).toBe(201);
      expect(response.json().url).toMatch(
        new RegExp(
          `^http://media\\.test/stores/${storeA}/products/${productId}/[0-9a-f-]{36}\\.${ext}$`,
        ),
      );
      expect(response.json()).not.toHaveProperty('storageKey');
    }
    expect(files(productId)).toHaveLength(3);
    const images = await list(productId);
    expect(images.map((i) => i.isPrimary)).toEqual([true, false, false]);
    expect(images.map((i) => i.position)).toEqual([0, 1, 2]);
  });

  it('decides the type from the content and ignores the file name', async () => {
    const productId = await newProduct();
    const disguised = await upload(productId, Buffer.from('<?php echo 1; ?>'), {
      filename: 'shell.png',
    });
    expect(disguised.statusCode).toBe(415);
    expect((await upload(productId, Buffer.alloc(0))).statusCode).toBe(415);
    expect(
      (await upload(productId, Buffer.from('GIF89a......'))).statusCode,
    ).toBe(415);
    const traversal = await upload(productId, PNG, {
      filename: '../../../evil.php',
    });
    expect(traversal.statusCode).toBe(201);
    expect(traversal.json().url).toMatch(/\.png$/);
    expect(files(productId)).toHaveLength(1);
    expect(await list(productId)).toHaveLength(1);
  });

  it('refuses files over 5 MB and leaves nothing behind', async () => {
    const productId = await newProduct();
    const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
    expect((await upload(productId, big)).statusCode).toBe(413);
    expect(files(productId)).toHaveLength(0);
  });

  it('refuses a request that is not an upload', async () => {
    const productId = await newProduct();
    const plain = await h.call(
      owner,
      'POST',
      `/catalog/products/${productId}/images`,
      { a: 1 },
    );
    expect(plain.statusCode).toBe(400);
    const { body, type } = multipart([{ name: 'altText', value: 'no file' }]);
    const empty = await h.app.inject({
      method: 'POST',
      url: `/api/v1/catalog/products/${productId}/images`,
      headers: { 'x-store-id': storeA, origin: ORIGIN, 'content-type': type },
      cookies: { baglu_at: owner.at },
      payload: body,
    });
    expect(empty.statusCode).toBe(400);
  });

  it('allows at most ten images and removes the file of a refused upload', async () => {
    const productId = await newProduct();
    for (let i = 0; i < 10; i++) {
      expect((await upload(productId, PNG)).statusCode).toBe(201);
    }
    expect((await upload(productId, PNG)).statusCode).toBe(409);
    expect(files(productId)).toHaveLength(10);
  });
});

describe('managing', () => {
  async function productWithThree() {
    const productId = await newProduct();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++)
      ids.push((await upload(productId, PNG)).json().id);
    return { productId, ids };
  }

  it('moves the primary flag, keeping exactly one', async () => {
    const { productId, ids } = await productWithThree();
    const response = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${productId}/images/${ids[2]}`,
      {
        isPrimary: true,
      },
    );
    expect(response.statusCode).toBe(200);
    const primaries = response
      .json()
      .filter((i: { isPrimary: boolean }) => i.isPrimary);
    expect(primaries.map((i: { id: string }) => i.id)).toEqual([ids[2]]);
    expect(
      (
        await h.call(
          owner,
          'PATCH',
          `/catalog/products/${productId}/images/${ids[2]}`,
          { isPrimary: false },
        )
      ).statusCode,
    ).toBe(400);
  });

  it('edits the alt text and can clear it', async () => {
    const { productId, ids } = await productWithThree();
    const set = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${productId}/images/${ids[0]}`,
      { altText: ' Frente ' },
    );
    expect(
      set.json().find((i: { id: string }) => i.id === ids[0]).altText,
    ).toBe('Frente');
    const cleared = await h.call(
      owner,
      'PATCH',
      `/catalog/products/${productId}/images/${ids[0]}`,
      { altText: null },
    );
    expect(
      cleared.json().find((i: { id: string }) => i.id === ids[0]).altText,
    ).toBeNull();
    expect(
      (
        await h.call(
          owner,
          'PATCH',
          `/catalog/products/${productId}/images/${ids[0]}`,
          { altText: 'x'.repeat(256) },
        )
      ).statusCode,
    ).toBe(400);
  });

  it('reorders only with the complete list of the product images', async () => {
    const { productId, ids } = await productWithThree();
    const put = (imageIds: string[]) =>
      h.call(owner, 'PUT', `/catalog/products/${productId}/images/order`, {
        imageIds,
      });
    const ok = await put([ids[2]!, ids[0]!, ids[1]!]);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().map((i: { id: string }) => i.id)).toEqual([
      ids[2],
      ids[0],
      ids[1],
    ]);
    for (const bad of [
      [ids[0]!],
      [ids[0]!, ids[0]!, ids[1]!],
      [...ids, randomUUID()],
      [ids[0]!, ids[1]!, randomUUID()],
      [],
    ]) {
      expect((await put(bad)).statusCode).toBe(400);
    }
  });

  it('deletes the file, and promotes the next image when the primary goes', async () => {
    const { productId, ids } = await productWithThree();
    expect(files(productId)).toHaveLength(3);
    expect(
      (
        await h.call(
          owner,
          'DELETE',
          `/catalog/products/${productId}/images/${ids[0]}`,
        )
      ).statusCode,
    ).toBe(204);
    expect(files(productId)).toHaveLength(2);
    const after = await list(productId);
    expect(after).toHaveLength(2);
    expect(after.filter((i) => i.isPrimary)).toHaveLength(1);
    expect(after.find((i) => i.isPrimary)!.id).toBe(ids[1]);
  });
});

describe('isolation and permissions', () => {
  it("cannot reach another store's product or images", async () => {
    const productId = await newProduct();
    const imageId = (await upload(productId, PNG)).json().id;
    expect((await upload(productId, PNG, { actor: ownerB })).statusCode).toBe(
      404,
    );
    expect(
      (await h.call(ownerB, 'GET', `/catalog/products/${productId}/images`))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await h.call(
          ownerB,
          'DELETE',
          `/catalog/products/${productId}/images/${imageId}`,
        )
      ).statusCode,
    ).toBe(404);
    expect(files(productId)).toHaveLength(1);
    expect(files(productId, ownerB.storeId)).toHaveLength(0);
  });

  it('lets staff manage images and requires a session', async () => {
    const productId = await newProduct();
    expect((await upload(productId, PNG, { actor: staff })).statusCode).toBe(
      201,
    );
    expect(
      (await h.anonymous('GET', `/catalog/products/${productId}/images`))
        .statusCode,
    ).toBe(401);
  });
});
