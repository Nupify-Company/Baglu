import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import type { Environment } from '../../config/env.validation.js';

/**
 * The connection to Valkey, shared by everything that has to agree across API
 * instances (rate limits, error counts). Without VALKEY_URL there is no client
 * and callers keep their state in memory, which is right for one process only.
 */
@Injectable()
export class ValkeyService implements OnApplicationShutdown {
  private readonly logger = new Logger('Valkey');
  readonly client: Redis | null;

  constructor(config: ConfigService<Environment, true>) {
    const url = config.get('VALKEY_URL', { infer: true });
    if (!url) {
      this.client = null;
      return;
    }
    this.client = new Redis(url, {
      // A request fails after two retries instead of hanging on a dead server.
      maxRetriesPerRequest: 2,
    });
    this.client.on('error', (error: Error) =>
      this.logger.warn(`Valkey error: ${error.message}`),
    );
  }

  get enabled(): boolean {
    return this.client !== null;
  }

  async ping(): Promise<boolean> {
    if (!this.client) return true;
    try {
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client?.quit().catch(() => undefined);
  }
}
