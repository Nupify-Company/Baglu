import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { MAX_IMAGE_BYTES } from './modules/catalog/images/image-file.js';
import type { Environment } from './config/env.validation.js';
import { TelemetryService } from './modules/observability/telemetry.service.js';

export async function configureApp(app: NestFastifyApplication) {
  const config = app.get<ConfigService<Environment, true>>(ConfigService);
  const prefix = config.get('API_PREFIX', { infer: true });
  const version = config.get('API_VERSION', { infer: true });
  const environment = config.get('NODE_ENV', { infer: true });

  await app.register(fastifyCookie);
  // Uploads are images: one file per request, capped well below the body limit.
  await app.register(fastifyMultipart, {
    limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 5, parts: 6 },
  });
  const telemetry = app.get(TelemetryService);
  const fastify = app.getHttpAdapter().getInstance();
  // First hook: everything after it, guards included, runs inside the span.
  fastify.addHook('onRequest', (request, _reply, done) =>
    telemetry.start(request, done),
  );
  fastify.addHook('onResponse', (request, reply, done) => {
    telemetry.finish(request, reply);
    done();
  });
  fastify.addHook('onSend', (request, reply, _payload, done) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Cross-Origin-Resource-Policy', 'same-site');
    // The development API docs page needs its own scripts.
    if (!request.url.startsWith('/docs')) {
      reply.header(
        'Content-Security-Policy',
        "default-src 'none'; frame-ancestors 'none'",
      );
    }
    if (environment === 'production') {
      reply.header(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }
    done();
  });
  // Cookie-authenticated responses must never be reused by a shared cache.
  app
    .getHttpAdapter()
    .getInstance()
    .addHook('onRequest', (_request, reply, done) => {
      reply.header('Cache-Control', 'private, no-store');
      done();
    });
  app.setGlobalPrefix(prefix);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: version });
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  if (environment === 'development') {
    const options = new DocumentBuilder()
      .setTitle('VitraFlow API')
      .setDescription('Digital catalog and inventory management platform')
      .setVersion(version)
      .build();
    SwaggerModule.setup('docs', app, () =>
      SwaggerModule.createDocument(app, options),
    );
  }

  return {
    prefix,
    version,
    environment,
    port: config.get('PORT', { infer: true }),
    host: config.get('HOST', { infer: true }),
  };
}
