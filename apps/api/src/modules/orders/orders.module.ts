import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule, type ThrottlerStorage } from '@nestjs/throttler';
import { THROTTLER_STORAGE } from '../valkey/valkey.module.js';
import type { Environment } from '../../config/env.validation.js';
import { CouponsModule } from '../coupons/coupons.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { DrizzleOrdersRepository } from './repositories/drizzle-orders.repository.js';
import { OrdersRepository } from './repositories/orders.repository.js';
import { PublicOrdersController } from './public-orders.controller.js';

@Module({
  imports: [
    TenancyModule,
    CatalogModule,
    CouponsModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, THROTTLER_STORAGE],
      useFactory: (
        config: ConfigService<Environment, true>,
        storage: ThrottlerStorage,
      ) => ({
        storage,
        throttlers: [
          {
            name: 'orders-ip',
            ttl: 60_000,
            limit: config.get('ORDER_RATE_LIMIT_PER_MINUTE', { infer: true }),
          },
          // The bag is priced more often than an order is placed.
          {
            name: 'quote-ip',
            ttl: 60_000,
            limit:
              config.get('ORDER_RATE_LIMIT_PER_MINUTE', { infer: true }) * 6,
          },
        ],
      }),
    }),
  ],
  controllers: [OrdersController, PublicOrdersController],
  providers: [
    OrdersService,
    { provide: OrdersRepository, useClass: DrizzleOrdersRepository },
  ],
})
export class OrdersModule {}
