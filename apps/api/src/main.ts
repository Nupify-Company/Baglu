import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { configureApp } from './configure-app.js';
import { JsonLogger } from './modules/observability/json-logger.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  let app: NestFastifyApplication | undefined;
  try {
    const { AppModule } = await import('./app.module.js');
    app = await NestFactory.create<NestFastifyApplication>(
      AppModule,
      new FastifyAdapter({
        // Hops are read before Nest's config exists; invalid values are
        // rejected later by the env schema.
        trustProxy: Math.min(
          5,
          Math.max(0, Number(process.env.TRUST_PROXY_HOPS) || 0),
        ) as unknown as boolean,
      }),
      {
        abortOnError: false,
        // One JSON object per line, with trace_id and store_id.
        logger: new JsonLogger(),
      },
    );
    const { prefix, version, environment, port, host } =
      await configureApp(app);
    app.enableShutdownHooks();
    await app.listen(port, host);
    logger.log(
      `Environment: ${environment}. API listening at ${await app.getUrl()}/${prefix}/v${version}`,
    );
    if (environment === 'development') {
      logger.log('Swagger available at /docs');
    }
  } catch (error) {
    logger.error(error instanceof Error ? error.message : 'API startup failed');
    process.exitCode = 1;
    await app
      ?.close()
      .catch(() => logger.error('Failed to close the application'));
  }
}

void bootstrap();
