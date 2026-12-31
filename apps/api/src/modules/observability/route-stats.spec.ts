import { RouteStats, percentile } from './route-stats.js';

describe('percentile', () => {
  it('uses the nearest rank', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(values, 50)).toBe(50);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile(values, 99)).toBe(99);
    expect(percentile([7], 99)).toBe(7);
    expect(percentile([], 95)).toBe(0);
    expect(percentile([5, 1, 3], 100)).toBe(5);
  });
});

describe('RouteStats', () => {
  it('counts requests, server errors and latency per route', () => {
    const stats = new RouteStats();
    const now = 1_700_000_000_000;
    for (let i = 1; i <= 100; i++)
      stats.record('/a/:id', i === 100 ? 500 : 200, i, now);
    stats.record('/b', 404, 10, now);
    const [a, b] = stats.snapshot(() => true, now);
    expect(a).toMatchObject({
      route: '/a/:id',
      requests: 100,
      serverErrors: 1,
      errorRate: 0.01,
    });
    expect(a!.latencyMs).toEqual({ p50: 50, p95: 95, p99: 99 });
    expect(b).toMatchObject({
      route: '/b',
      requests: 1,
      serverErrors: 0,
      errorRate: 0,
    });
  });

  it('computes the rate over the last five minutes only', () => {
    const stats = new RouteStats();
    const t0 = 1_700_000_000_000;
    for (let i = 0; i < 10; i++) stats.record('/r', 200, 1, t0);
    expect(stats.snapshot(() => true, t0)[0]!.requestsPerMinute).toBe(2);
    expect(
      stats.snapshot(() => true, t0 + 6 * 60_000)[0]!.requestsPerMinute,
    ).toBe(0);
  });

  it('keeps only the latest durations, so memory stays bounded', () => {
    const stats = new RouteStats();
    for (let i = 0; i < 1_000; i++) stats.record('/r', 200, 1000);
    for (let i = 0; i < 1_000; i++) stats.record('/r', 200, 1);
    const snapshot = stats.snapshot()[0]!;
    expect(snapshot.requests).toBe(2_000);
    expect(snapshot.latencyMs.p99).toBe(1);
  });

  it('filters routes', () => {
    const stats = new RouteStats();
    stats.record('/public/x', 200, 1);
    stats.record('/private/x', 200, 1);
    expect(
      stats
        .snapshot((route) => route.startsWith('/public'))
        .map((r) => r.route),
    ).toEqual(['/public/x']);
  });
});
