import { Injectable } from '@nestjs/common';

const DAY_MS = 86_400_000;
const MAX_PER_STORE = 5_000;

/**
 * Server errors (5xx) per store, kept in memory for the last 24 hours. The
 * platform panel reads it to show a store's health. It restarts empty with the
 * process; durable history belongs to the telemetry backend.
 */
@Injectable()
export class ErrorTracker {
  private readonly byStore = new Map<string, number[]>();

  record(storeId: string, at = Date.now()): void {
    const times = this.byStore.get(storeId) ?? [];
    times.push(at);
    if (times.length > MAX_PER_STORE) times.shift();
    this.byStore.set(storeId, times);
  }

  summary(storeId: string, now = Date.now()) {
    const recent = (this.byStore.get(storeId) ?? []).filter(
      (t) => t > now - DAY_MS,
    );
    this.byStore.set(storeId, recent);
    const last = recent[recent.length - 1];
    return {
      last24Hours: recent.length,
      lastAt: last === undefined ? null : new Date(last),
    };
  }
}
