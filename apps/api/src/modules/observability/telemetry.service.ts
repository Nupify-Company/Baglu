import {
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type Histogram,
  type Span,
  SpanKind,
  SpanStatusCode,
  context as otelContext,
  metrics,
  trace,
} from '@opentelemetry/api';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import {
  BatchSpanProcessor,
  NodeTracerProvider,
} from '@opentelemetry/sdk-trace-node';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Environment } from '../../config/env.validation.js';
import { formatLine } from './json-logger.js';
import { currentStoreId, runInRequestContext } from './request-context.js';
import { RouteStats } from './route-stats.js';

interface InFlight {
  span: Span;
}

const SKIPPED = /\/health(\/|$)/;
export const isPublicRoute = (route: string): boolean =>
  /\/public\//.test(route);

/**
 * Spans, metrics and access logs for every request. Spans always exist (so a
 * trace id is always there for the logs); they are exported only when a
 * collector is configured.
 */
@Injectable()
export class TelemetryService implements OnModuleInit, OnApplicationShutdown {
  readonly stats = new RouteStats();
  private readonly startedAt = Date.now();
  private readonly inFlight = new WeakMap<FastifyRequest, InFlight>();
  private tracerProvider?: NodeTracerProvider;
  private meterProvider?: MeterProvider;
  private duration?: Histogram;

  constructor(private readonly config: ConfigService<Environment, true>) {}

  onModuleInit(): void {
    const endpoint = this.config.get('OTEL_EXPORTER_OTLP_ENDPOINT', {
      infer: true,
    });
    const resource = resourceFromAttributes({
      'service.name': this.config.get('OTEL_SERVICE_NAME', { infer: true }),
    });
    const base = endpoint?.replace(/\/$/, '');

    this.tracerProvider = new NodeTracerProvider({
      resource,
      spanProcessors: base
        ? [
            new BatchSpanProcessor(
              new OTLPTraceExporter({ url: `${base}/v1/traces` }),
            ),
          ]
        : [],
    });
    // The global slot can be taken only once per process; a second app in the
    // same process (tests) keeps the first provider.
    this.tracerProvider.register();

    this.meterProvider = new MeterProvider({
      resource,
      readers: base
        ? [
            new PeriodicExportingMetricReader({
              exporter: new OTLPMetricExporter({ url: `${base}/v1/metrics` }),
              exportIntervalMillis: 30_000,
            }),
          ]
        : [],
    });
    metrics.setGlobalMeterProvider(this.meterProvider);
    this.duration = this.meterProvider
      .getMeter('baglu-api')
      .createHistogram('http.server.request.duration', {
        unit: 's',
        description: 'Duration of HTTP server requests',
        advice: {
          explicitBucketBoundaries: [
            0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10,
          ],
        },
      });
  }

  async onApplicationShutdown(): Promise<void> {
    await this.tracerProvider?.shutdown().catch(() => undefined);
    await this.meterProvider?.shutdown().catch(() => undefined);
  }

  uptimeSeconds(): number {
    return Math.round((Date.now() - this.startedAt) / 1000);
  }

  /** Opens the span and the request context; `proceed` runs inside both. */
  start(request: FastifyRequest, proceed: () => void): void {
    if (SKIPPED.test(request.url)) return proceed();
    const span = trace
      .getTracer('baglu-api')
      .startSpan(`${request.method} request`, {
        kind: SpanKind.SERVER,
        attributes: { 'http.request.method': request.method },
      });
    this.inFlight.set(request, { span });
    otelContext.with(trace.setSpan(otelContext.active(), span), () =>
      runInRequestContext(proceed),
    );
  }

  /** Closes the span, records the metrics and writes one access line. */
  finish(request: FastifyRequest, reply: FastifyReply): void {
    const entry = this.inFlight.get(request);
    if (!entry) return;
    this.inFlight.delete(request);
    const status = reply.statusCode;
    // The route template, never the real URL: no ids, slugs or query strings.
    const route = request.routeOptions?.url ?? 'unmatched';
    const durationMs = reply.elapsedTime;
    const storeId = request.tenant?.storeId ?? currentStoreId();

    const { span } = entry;
    span.updateName(`${request.method} ${route}`);
    span.setAttributes({
      'http.route': route,
      'http.response.status_code': status,
      ...(storeId ? { 'baglu.store_id': storeId } : {}),
    });
    if (status >= 500) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end();

    this.duration?.record(durationMs / 1000, {
      'http.request.method': request.method,
      'http.route': route,
      'http.response.status_code': status,
    });
    this.stats.record(route, status, durationMs);

    const line = formatLine(
      status >= 500 ? 'error' : 'info',
      'request',
      'Http',
      {
        // The span is already closed; carry its ids explicitly.
        store_id: storeId,
        method: request.method,
        route,
        status,
        duration_ms: Math.round(durationMs),
      },
    );
    const withTrace = JSON.parse(line) as Record<string, unknown>;
    withTrace.trace_id = span.spanContext().traceId;
    withTrace.span_id = span.spanContext().spanId;
    if (this.config.get('NODE_ENV', { infer: true }) !== 'test') {
      process.stdout.write(`${JSON.stringify(withTrace)}\n`);
    }
  }
}
