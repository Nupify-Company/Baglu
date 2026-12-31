import { type Actor, Harness } from './helpers/harness.js';
import { storeSlug } from './helpers/catalog.js';

let h: Harness;
let owner: Actor;
let admin: Actor;
let staff: Actor;
let ownerB: Actor;
let slug: string;

beforeAll(async () => {
  h = await Harness.start();
  const store = await h.createStore('settings-a');
  const storeB = await h.createStore('settings-b');
  slug = await storeSlug(h, store);
  owner = await h.createActor(store, 'OWNER');
  admin = await h.createActor(store, 'ADMIN');
  staff = await h.createActor(store, 'STAFF');
  ownerB = await h.createActor(storeB, 'OWNER');
});
afterAll(() => h.stop());

const patch = (body: Record<string, unknown>, actor = owner) =>
  h.call(actor, 'PATCH', '/settings', body);
const week = (open: Partial<{ opensAt: string; closesAt: string }> = {}) =>
  Array.from({ length: 7 }, (_, day) =>
    day === 0
      ? { day, closed: true }
      : {
          day,
          closed: false,
          opensAt: open.opensAt ?? '09:00',
          closesAt: open.closesAt ?? '18:00',
        },
  );

describe('settings', () => {
  it('lets owner, admin and staff read, and owner and admin edit', async () => {
    expect((await h.call(staff, 'GET', '/settings')).statusCode).toBe(200);
    expect((await patch({ description: 'Hi' }, staff)).statusCode).toBe(403);
    expect((await patch({ description: 'Hi' }, admin)).statusCode).toBe(200);
    expect(
      (await patch({ description: 'Hello' }, owner)).json().description,
    ).toBe('Hello');
    expect((await h.anonymous('GET', '/settings')).statusCode).toBe(401);
  });

  it('saves contact, appearance, payment and delivery info', async () => {
    const response = await patch({
      name: ' Loja Nova ',
      email: 'loja@example.com',
      phone: '11999998888',
      whatsappNumber: '5511999998888',
      instagramUrl: 'https://instagram.com/loja',
      logoUrl: 'https://cdn.example.com/logo.png',
      primaryColor: '#1A1A1A',
      accentColor: '#c8a96a',
      paymentMethods: ['Pix', ' Cartão '],
      deliveryInfo: 'Retirada na loja ou entrega local.',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      name: 'Loja Nova',
      email: 'loja@example.com',
      phone: '11999998888',
      whatsappNumber: '5511999998888',
      primaryColor: '#1A1A1A',
      paymentMethods: ['Pix', 'Cartão'],
      deliveryInfo: 'Retirada na loja ou entrega local.',
    });
    expect((await h.call(owner, 'GET', '/settings')).json().name).toBe(
      'Loja Nova',
    );
  });

  it('changes only what is sent, and null clears an optional field', async () => {
    await patch({ description: 'Keep me', primaryColor: '#000000' });
    const cleared = (await patch({ primaryColor: null })).json();
    expect(cleared.primaryColor).toBeNull();
    expect(cleared.description).toBe('Keep me');
    expect((await patch({})).json().description).toBe('Keep me');
  });

  it('validates colors, links, numbers and sizes', async () => {
    for (const body of [
      { primaryColor: 'red' },
      { primaryColor: '#12345' },
      { textColor: '#GGGGGG' },
      { logoUrl: 'javascript:alert(1)' },
      { logoUrl: 'ftp://x.com/a.png' },
      { logoUrl: 'not a url' },
      { instagramUrl: 'data:text/html,<script>' },
      { email: 'nope' },
      { phone: '12' },
      { whatsappNumber: '+55 11 99999-8888' },
      { name: '   ' },
      { name: 'x'.repeat(151) },
      { description: 'x'.repeat(2001) },
      { paymentMethods: Array.from({ length: 16 }, (_, i) => `m${i}`) },
      { paymentMethods: [''] },
      { paymentMethods: [1] },
      { unknownField: 1 },
    ]) {
      expect((await patch(body)).statusCode, JSON.stringify(body)).toBe(400);
    }
  });

  it('keeps stores apart', async () => {
    await patch({ description: 'Only A' });
    await patch({ description: 'Only B' }, ownerB);
    expect((await h.call(owner, 'GET', '/settings')).json().description).toBe(
      'Only A',
    );
    expect((await h.call(ownerB, 'GET', '/settings')).json().description).toBe(
      'Only B',
    );
  });
});

describe('opening hours', () => {
  it('starts closed everywhere, with the Brasilia timezone', async () => {
    const response = await h.call(owner, 'GET', '/settings/hours');
    expect(response.json().timezone).toBe('America/Sao_Paulo');
    expect(response.json().days).toHaveLength(7);
    expect(
      response.json().days.every((d: { closed: boolean }) => d.closed),
    ).toBe(true);
  });

  it('stores a week with closed days, and shows it on the public page', async () => {
    const saved = await h.call(owner, 'PUT', '/settings/hours', {
      days: week(),
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().days[0]).toEqual({
      day: 0,
      closed: true,
      opensAt: null,
      closesAt: null,
    });
    expect(saved.json().days[3]).toEqual({
      day: 3,
      closed: false,
      opensAt: '09:00',
      closesAt: '18:00',
    });
    const store = (await h.anonymous('GET', `/public/stores/${slug}`)).json();
    expect(store.info.timezone).toBe('America/Sao_Paulo');
    expect(store.info.openingHours).toHaveLength(7);
    expect(store.info.paymentMethods).toBeInstanceOf(Array);
  });

  it('orders the days and refuses bad weeks', async () => {
    const shuffled = [...week()].reverse();
    const ok = await h.call(owner, 'PUT', '/settings/hours', {
      days: shuffled,
    });
    expect(ok.json().days.map((d: { day: number }) => d.day)).toEqual([
      0, 1, 2, 3, 4, 5, 6,
    ]);
    const bad: unknown[] = [
      week().slice(0, 6),
      [...week().slice(0, 6), { day: 0, closed: true }],
      [...week().slice(0, 6), { day: 7, closed: true }],
      week({ opensAt: '18:00', closesAt: '09:00' }),
      week({ opensAt: '09:00', closesAt: '09:00' }),
      week({ opensAt: '9:00' }),
      week({ closesAt: '24:00' }),
      [
        { day: 0, closed: true, opensAt: '09:00', closesAt: '10:00' },
        ...week().slice(1),
      ],
      [{ day: 0, closed: false }, ...week().slice(1)],
    ];
    for (const days of bad) {
      expect(
        (await h.call(owner, 'PUT', '/settings/hours', { days })).statusCode,
        JSON.stringify(days),
      ).toBe(400);
    }
  });

  it('is edited by owner and admin only, and isolated per store', async () => {
    expect(
      (await h.call(staff, 'PUT', '/settings/hours', { days: week() }))
        .statusCode,
    ).toBe(403);
    expect(
      (await h.call(admin, 'PUT', '/settings/hours', { days: week() }))
        .statusCode,
    ).toBe(200);
    expect(
      (await h.call(ownerB, 'GET', '/settings/hours'))
        .json()
        .days.every((d: { closed: boolean }) => d.closed),
    ).toBe(true);
  });
});
