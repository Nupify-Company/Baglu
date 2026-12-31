const MINUTE = 60_000;
const WINDOW_MINUTES = 5;
const RESERVOIR = 1_000;

export interface RouteSnapshot {
  route: string;
  requests: number;
  serverErrors: number;
  errorRate: number;
  requestsPerMinute: number;
  latencyMs: { p50: number; p95: number; p99: number };
}

interface Entry {
  requests: number;
  serverErrors: number;
  /** Ring of the latest durations, in milliseconds. */
  durations: number[];
  next: number;
  /** Requests per minute bucket, for the rate. */
  buckets: Map<number, number>;
}

/** Nearest-rank percentile of an unsorted list. */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1]!;
}

/**
 * Rate, errors and latency per route template, kept in memory for the
 * platform panel. The same numbers go to the OpenTelemetry histogram for
 * long-term storage; this is the quick look.
 */
export class RouteStats {
  private readonly routes = new Map<string, Entry>();

  record(route: string, status: number, durationMs: number, now = Date.now()) {
    let entry = this.routes.get(route);
    if (!entry) {
      entry = {
        requests: 0,
        serverErrors: 0,
        durations: [],
        next: 0,
        buckets: new Map(),
      };
      this.routes.set(route, entry);
    }
    entry.requests += 1;
    if (status >= 500) entry.serverErrors += 1;
    if (entry.durations.length < RESERVOIR) entry.durations.push(durationMs);
    else {
      entry.durations[entry.next] = durationMs;
      entry.next = (entry.next + 1) % RESERVOIR;
    }
    const minute = Math.floor(now / MINUTE);
    entry.buckets.set(minute, (entry.buckets.get(minute) ?? 0) + 1);
    for (const key of entry.buckets.keys()) {
      if (key <= minute - WINDOW_MINUTES) entry.buckets.delete(key);
    }
  }

  snapshot(
    filter: (route: string) => boolean = () => true,
    now = Date.now(),
  ): RouteSnapshot[] {
    const minute = Math.floor(now / MINUTE);
    return [...this.routes]
      .filter(([route]) => filter(route))
      .map(([route, entry]) => {
        let recent = 0;
        for (const [key, count] of entry.buckets) {
          if (key > minute - WINDOW_MINUTES) recent += count;
        }
        return {
          route,
          requests: entry.requests,
          serverErrors: entry.serverErrors,
          errorRate: entry.requests ? entry.serverErrors / entry.requests : 0,
          requestsPerMinute: recent / WINDOW_MINUTES,
          latencyMs: {
            p50: percentile(entry.durations, 50),
            p95: percentile(entry.durations, 95),
            p99: percentile(entry.durations, 99),
          },
        };
      })
      .sort((a, b) => b.requests - a.requests);
  }
}
