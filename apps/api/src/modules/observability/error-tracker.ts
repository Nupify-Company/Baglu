import { Injectable, Logger } from '@nestjs/common';
import { ValkeyService } from '../valkey/valkey.service.js';

const DAY_MS = 86_400_000;
const MAX_PER_STORE = 5_000;

/**
 * Server errors (5xx) per store over the last 24 hours. The platform panel
 * reads it to show a store's health. With Valkey the count is shared by every
 * API instance and survives restarts; without it each process counts alone.
 * Durable history belongs to the telemetry backend.
 */
@Injectable()
export class ErrorTracker {
  private readonly logger = new Logger('ErrorTracker');
  private readonly byStore = new Map<string, number[]>();

  constructor(private readonly valkey: ValkeyService) {}

  async record(storeId: string, at = Date.now()): Promise<void> {
    const redis = this.valkey.client;
    if (redis) {
      const key = `errors:${storeId}`;
      try {
        await redis
          .multi()
          // The member is unique even for errors in the same millisecond.
          .zadd(key, at, `${at}:${Math.random().toString(36).slice(2)}`)
          .zremrangebyscore(key, '-inf', at - DAY_MS)
          .zremrangebyrank(key, 0, -MAX_PER_STORE - 1)
          .pexpire(key, DAY_MS)
          .exec();
      } catch (error) {
        this.logger.warn(`Could not record error: ${(error as Error).message}`);
      }
      return;
    }
    const times = this.byStore.get(storeId) ?? [];
    times.push(at);
    if (times.length > MAX_PER_STORE) times.shift();
    this.byStore.set(storeId, times);
  }

  async summary(
    storeId: string,
    now = Date.now(),
  ): Promise<{ last24Hours: number; lastAt: Date | null }> {
    const redis = this.valkey.client;
    if (redis) {
      try {
        const key = `errors:${storeId}`;
        const since = now - DAY_MS;
        const [count, last] = await Promise.all([
          redis.zcount(key, since, '+inf'),
          redis.zrange(key, 0, 0, 'REV', 'WITHSCORES'),
        ]);
        const lastAt = last[1] ? Number(last[1]) : undefined;
        return {
          last24Hours: count,
          lastAt: lastAt && lastAt > since ? new Date(lastAt) : null,
        };
      } catch (error) {
        this.logger.warn(`Could not read errors: ${(error as Error).message}`);
        return { last24Hours: 0, lastAt: null };
      }
    }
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
