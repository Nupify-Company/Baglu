import { type ArgumentsHost, Catch, HttpException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { ErrorTracker } from './error-tracker.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Behaves like Nest's own filter, and counts server errors per store. */
@Catch()
export class ErrorRecordingFilter extends BaseExceptionFilter {
  constructor(private readonly tracker: ErrorTracker) {
    super();
  }

  override catch(exception: unknown, host: ArgumentsHost): void {
    const status =
      exception instanceof HttpException ? exception.getStatus() : 500;
    if (status >= 500 && host.getType() === 'http') {
      const store = host.switchToHttp().getRequest<FastifyRequest>().headers[
        'x-store-id'
      ];
      if (typeof store === 'string' && UUID.test(store)) {
        void this.tracker.record(store.toLowerCase());
      }
    }
    super.catch(exception, host);
  }
}
