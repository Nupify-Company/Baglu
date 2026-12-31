import { context, trace } from '@opentelemetry/api';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { MAX_LOG_MESSAGE, formatLine, scrub } from './json-logger.js';
import { runInRequestContext, setRequestStore } from './request-context.js';

describe('scrub', () => {
  it('masks e-mail addresses and long digit runs', () => {
    expect(scrub('contact maria.silva+x@example.com now')).toBe(
      'contact [email] now',
    );
    expect(scrub('phone 11 98888-7777 and (11) 98888 7777')).toBe(
      'phone [number] and [number]',
    );
    expect(scrub('cpf 123.456.789-09')).toBe('cpf [number]');
    expect(scrub('order 42 of 3 items')).toBe('order 42 of 3 items');
  });

  it('cuts a huge message, and stays fast on one with no e-mail in it', () => {
    const huge = 'a'.repeat(2_000_000);
    const started = Date.now();
    const result = scrub(huge);
    expect(Date.now() - started).toBeLessThan(500);
    expect(result).toHaveLength(MAX_LOG_MESSAGE + '…[truncated]'.length);
    expect(result.endsWith('…[truncated]')).toBe(true);
  });

  it('masks what sits inside the kept part and leaves short text alone', () => {
    const text = `x@example.com ${'b'.repeat(5_000)}`;
    expect(scrub(text).startsWith('[email] bbb')).toBe(true);
    expect(scrub('short message')).toBe('short message');
  });
});

describe('formatLine', () => {
  it('writes one JSON object with the level, message and context', () => {
    const line = formatLine('warn', 'something odd', 'Orders');
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toMatchObject({
      level: 'warn',
      msg: 'something odd',
      context: 'Orders',
    });
    expect(Date.parse(JSON.parse(line).time)).not.toBeNaN();
  });

  it('adds the trace id and the store id when they are known', () => {
    const provider = new NodeTracerProvider();
    provider.register();
    const span = provider.getTracer('test').startSpan('s');
    const storeId = '8b6f2c3e-1111-4222-8333-444455556666';
    const parsed = runInRequestContext(() => {
      setRequestStore(storeId);
      return context.with(trace.setSpan(context.active(), span), () =>
        JSON.parse(formatLine('info', 'hello', 'Test')),
      );
    });
    expect(parsed.trace_id).toBe(span.spanContext().traceId);
    expect(parsed.span_id).toBe(span.spanContext().spanId);
    expect(parsed.store_id).toBe(storeId);
  });

  it('never prints personal data from a message or an error', () => {
    const line = formatLine(
      'error',
      new Error('failed for ana@example.com 11988887777'),
      'X',
    );
    expect(line).not.toContain('ana@example.com');
    expect(line).not.toContain('11988887777');
  });

  it('leaves the ids out when there is no request', () => {
    const parsed = JSON.parse(formatLine('info', 'boot', 'Main'));
    expect(parsed.store_id).toBeUndefined();
    expect(parsed.trace_id).toBeUndefined();
  });
});
