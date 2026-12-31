import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule, type ThrottlerStorage } from '@nestjs/throttler';
import { THROTTLER_STORAGE } from '../valkey/valkey.module.js';
import { AuditQueryService } from '../audit/audit-query.service.js';
import { Argon2PasswordHasher } from '../auth/argon2-password-hasher.js';
import { PasswordHasher } from '../auth/password-hasher.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { PlatformAuthController } from './platform-auth.controller.js';
import { PlatformAuthGuard } from './platform-auth.guard.js';
import { PlatformAuthService } from './platform-auth.service.js';
import { PlatformSessionModule } from './platform-session.module.js';
import { PlatformMetricsController } from './platform-metrics.controller.js';
import { DrizzlePlatformStoresRepository } from './repositories/drizzle-platform-stores.repository.js';
import { PlatformStoresRepository } from './repositories/platform-stores.repository.js';
import { PlatformStoresController } from './platform-stores.controller.js';
import { PlatformStoresService } from './platform-stores.service.js';

function accountKey(req: Record<string, unknown>): string {
  const body = req.body as { email?: unknown } | undefined;
  const email =
    typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  return `${String(req.ip)}:${email}`;
}

@Module({
  imports: [
    TenancyModule,
    PlatformSessionModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, THROTTLER_STORAGE],
      useFactory: (config: ConfigService, storage: ThrottlerStorage) => {
        // Tests raise the limits; production keeps them tight.
        const loose =
          config.get('NODE_ENV') === 'test' &&
          process.env.TEST_PLATFORM_LIMIT === undefined;
        return {
          storage,
          throttlers: [
            { name: 'platform-ip', ttl: 60_000, limit: loose ? 10_000 : 10 },
            {
              name: 'platform-account',
              ttl: 60_000,
              limit: loose ? 10_000 : 5,
              getTracker: accountKey,
            },
          ],
        };
      },
    }),
  ],
  controllers: [
    PlatformAuthController,
    PlatformStoresController,
    PlatformMetricsController,
  ],
  providers: [
    PlatformAuthService,
    PlatformAuthGuard,
    PlatformStoresService,
    {
      provide: PlatformStoresRepository,
      useClass: DrizzlePlatformStoresRepository,
    },
    AuditQueryService,
    { provide: PasswordHasher, useClass: Argon2PasswordHasher },
  ],
  exports: [PlatformAuthService],
})
export class PlatformModule {}
