import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { ValkeyService } from '../src/modules/valkey/valkey.service.js';
import { ValkeyThrottlerStorage } from '../src/modules/valkey/valkey-throttler.storage.js';
import { ErrorTracker } from '../src/modules/observability/error-tracker.js';

const url = process.env.TEST_VALKEY_URL ?? 'redis://127.0.0.1:6380';
let valkey: ValkeyService;

beforeAll(() => {
  valkey = new ValkeyService({
    get: () => url,
  } as unknown as ConfigService<never, true>);
});

afterAll(async () => {
  await valkey.onApplicationShutdown();
});

describe('ValkeyThrottlerStorage', () => {
  it('counts hits per key and window', async () => {
    const storage = new ValkeyThrottlerStorage(valkey.client!);
    const key = randomUUID();
    const first = await storage.increment(key, 60_000, 2, 0, 'test');
    const second = await storage.increment(key, 60_000, 2, 0, 'test');
    const third = await storage.increment(key, 60_000, 2, 0, 'test');
    expect([first.totalHits, second.totalHits, third.totalHits]).toEqual([
      1, 2, 3,
    ]);
    expect(third.timeToExpire).toBeGreaterThan(0);
    expect(third.isBlocked).toBe(false);
    const other = await storage.increment(randomUUID(), 60_000, 2, 0, 'test');
    expect(other.totalHits).toBe(1);
  });

  it('blocks a key that passes the limit, and only that key', async () => {
    const storage = new ValkeyThrottlerStorage(valkey.client!);
    const key = randomUUID();
    await storage.increment(key, 60_000, 1, 30_000, 'test');
    const over = await storage.increment(key, 60_000, 1, 30_000, 'test');
    expect(over.isBlocked).toBe(true);
    expect(over.timeToBlockExpire).toBeGreaterThan(0);
    const again = await storage.increment(key, 60_000, 1, 30_000, 'test');
    expect(again.isBlocked).toBe(true);
    const fresh = await storage.increment(
      randomUUID(),
      60_000,
      1,
      30_000,
      'test',
    );
    expect(fresh.isBlocked).toBe(false);
  });

  it('starts a new window once the old one ends', async () => {
    const storage = new ValkeyThrottlerStorage(valkey.client!);
    const key = randomUUID();
    await storage.increment(key, 150, 5, 0, 'test');
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await storage.increment(key, 150, 5, 0, 'test')).totalHits).toBe(1);
  });
});

describe('ErrorTracker on Valkey', () => {
  it('is shared by every instance and forgets what is older than a day', async () => {
    const store = randomUUID();
    const a = new ErrorTracker(valkey);
    const b = new ErrorTracker(valkey);
    const now = Date.now();
    await a.record(store, now - 90_000_000);
    await a.record(store, now - 1_000);
    await b.record(store, now);
    await b.record(store, now);
    const summary = await a.summary(store, now);
    expect(summary.last24Hours).toBe(3);
    expect(summary.lastAt?.getTime()).toBe(now);
  });

  it('keeps per-store counts apart', async () => {
    const tracker = new ErrorTracker(valkey);
    const [x, y] = [randomUUID(), randomUUID()];
    await tracker.record(x);
    expect((await tracker.summary(x)).last24Hours).toBe(1);
    expect((await tracker.summary(y)).last24Hours).toBe(0);
  });
});

describe('without VALKEY_URL', () => {
  it('keeps counting in memory', async () => {
    const none = new ValkeyService({
      get: () => undefined,
    } as unknown as ConfigService<never, true>);
    expect(none.enabled).toBe(false);
    const tracker = new ErrorTracker(none);
    const store = randomUUID();
    await tracker.record(store);
    expect((await tracker.summary(store)).last24Hours).toBe(1);
  });
});
