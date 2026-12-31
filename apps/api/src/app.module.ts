import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { validateEnv } from './config/env.validation.js';
import { CouponsModule } from './modules/coupons/coupons.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { ObservabilityModule } from './modules/observability/observability.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { ValkeyModule } from './modules/valkey/valkey.module.js';
import { BannersModule } from './modules/banners/banners.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { StorageModule } from './modules/storage/storage.module.js';
import { DatabaseModule } from './database/database.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { StoresModule } from './modules/stores/stores.module.js';
import { TenancyModule } from './modules/tenancy/tenancy.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      ignoreEnvFile: process.env.NODE_ENV === 'test',
      envFilePath: [
        resolve(import.meta.dirname, '../.env'),
        resolve(import.meta.dirname, '../../../.env'),
      ],
      validate: validateEnv,
    }),
    DatabaseModule,
    AuditModule,
    ValkeyModule,
    MailModule,
    ObservabilityModule,
    StorageModule,
    AuthModule,
    TenancyModule,
    StoresModule,
    CatalogModule,
    // Keep modules that import TenancyModule after AuthModule: guard order follows import order.
    SettingsModule,
    BannersModule,
    CouponsModule,
    OrdersModule,
    PlatformModule,
    HealthModule,
  ],
})
export class AppModule {}
