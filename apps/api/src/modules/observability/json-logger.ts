import { type LoggerService } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import { currentStoreId } from './request-context.js';

type Level = 'error' | 'warn' | 'info' | 'debug' | 'verbose' | 'fatal';

const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
// Ten or more digits, even when spaced or dashed: phones and documents.
const LONG_NUMBER = /\(?\d(?:[\s().-]{0,2}\d){9,}/g;

// The e-mail pattern costs time quadratic in the length of the text, so a huge
// message is cut before it is scanned.
export const MAX_LOG_MESSAGE = 4_000;

/** Last line of defence: personal data that slipped into a message is masked. */
export function scrub(text: string): string {
  const bounded =
    text.length > MAX_LOG_MESSAGE
      ? `${text.slice(0, MAX_LOG_MESSAGE)}…[truncated]`
      : text;
  return bounded.replace(EMAIL, '[email]').replace(LONG_NUMBER, '[number]');
}

export function formatLine(
  level: Level,
  message: unknown,
  context: string | undefined,
  extra: Record<string, unknown> = {},
): string {
  const span = trace.getActiveSpan()?.spanContext();
  const text =
    message instanceof Error
      ? message.message
      : typeof message === 'string'
        ? message
        : JSON.stringify(message);
  return JSON.stringify({
    time: new Date().toISOString(),
    level,
    context,
    msg: scrub(text),
    trace_id: span?.traceId,
    span_id: span?.spanId,
    store_id: extra.store_id ?? currentStoreId(),
    ...Object.fromEntries(
      Object.entries(extra).filter(([key]) => key !== 'store_id'),
    ),
  });
}

/** One JSON object per line on stdout, ready for a log collector. */
export class JsonLogger implements LoggerService {
  private emit(level: Level, message: unknown, params: unknown[]) {
    const last = params[params.length - 1];
    const context = typeof last === 'string' ? last : undefined;
    const line = formatLine(level, message, context);
    (level === 'error' || level === 'fatal'
      ? process.stderr
      : process.stdout
    ).write(`${line}\n`);
  }

  log(message: unknown, ...params: unknown[]) {
    this.emit('info', message, params);
  }
  error(message: unknown, ...params: unknown[]) {
    this.emit('error', message, params);
  }
  warn(message: unknown, ...params: unknown[]) {
    this.emit('warn', message, params);
  }
  debug(message: unknown, ...params: unknown[]) {
    this.emit('debug', message, params);
  }
  verbose(message: unknown, ...params: unknown[]) {
    this.emit('verbose', message, params);
  }
  fatal(message: unknown, ...params: unknown[]) {
    this.emit('fatal', message, params);
  }
}
