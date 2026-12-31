import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CategoriesController } from './categories/categories.controller.js';
import { CategoriesService } from './categories/categories.service.js';
import { CategoriesRepository } from './categories/repositories/categories.repository.js';
import { DrizzleCategoriesRepository } from './categories/repositories/drizzle-categories.repository.js';
import { OptionsRepository } from './options/repositories/options.repository.js';
import { DrizzleOptionsRepository } from './options/repositories/drizzle-options.repository.js';
import { VariantsRepository } from './variants/repositories/variants.repository.js';
import { DrizzleVariantsRepository } from './variants/repositories/drizzle-variants.repository.js';
import { StockRepository } from './stock/repositories/stock.repository.js';
import { DrizzleStockRepository } from './stock/repositories/drizzle-stock.repository.js';
import { ProductsRepository } from './products/repositories/products.repository.js';
import { DrizzleProductsRepository } from './products/repositories/drizzle-products.repository.js';
import { ImagesRepository } from './images/repositories/images.repository.js';
import { DrizzleImagesRepository } from './images/repositories/drizzle-images.repository.js';
import { ImagesController } from './images/images.controller.js';
import { ImagesService } from './images/images.service.js';
import { OptionsController } from './options/options.controller.js';
import { OptionsService } from './options/options.service.js';
import { PublicCatalogRepository } from './public/repositories/public-catalog.repository.js';
import { DrizzlePublicCatalogRepository } from './public/repositories/drizzle-public-catalog.repository.js';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule, type ThrottlerStorage } from '@nestjs/throttler';
import type { Environment } from '../../config/env.validation.js';
import { THROTTLER_STORAGE } from '../valkey/valkey.module.js';
import { PublicCatalogController } from './public/public-catalog.controller.js';
import { PublicCatalogService } from './public/public-catalog.service.js';
import { StockHistoryController } from './stock/stock-history.controller.js';
import { StockHistoryService } from './stock/stock-history.service.js';
import { StockController } from './stock/stock.controller.js';
import { StockService } from './stock/stock.service.js';
import { VariantsController } from './variants/variants.controller.js';
import { VariantsService } from './variants/variants.service.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsService } from './products/products.service.js';

@Module({
  imports: [
    TenancyModule,
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, THROTTLER_STORAGE],
      useFactory: (
        config: ConfigService<Environment, true>,
        storage: ThrottlerStorage,
      ) => {
        // Tests read the catalog far more than a shopper would; they can
        // set TEST_CATALOG_LIMIT to exercise the real limit.
        const test = config.get('NODE_ENV', { infer: true }) === 'test';
        const limit = test
          ? Number(process.env.TEST_CATALOG_LIMIT ?? 100_000)
          : config.get('CATALOG_RATE_LIMIT_PER_MINUTE', { infer: true });
        return {
          storage,
          throttlers: [
            {
              name: 'catalog-ip',
              ttl: 60_000,
              limit,
            },
          ],
        };
      },
    }),
  ],
  controllers: [
    CategoriesController,
    ProductsController,
    OptionsController,
    VariantsController,
    StockController,
    ImagesController,
    StockHistoryController,
    PublicCatalogController,
  ],
  providers: [
    { provide: CategoriesRepository, useClass: DrizzleCategoriesRepository },
    { provide: OptionsRepository, useClass: DrizzleOptionsRepository },
    { provide: VariantsRepository, useClass: DrizzleVariantsRepository },
    { provide: StockRepository, useClass: DrizzleStockRepository },
    {
      provide: PublicCatalogRepository,
      useClass: DrizzlePublicCatalogRepository,
    },
    { provide: ImagesRepository, useClass: DrizzleImagesRepository },
    { provide: ProductsRepository, useClass: DrizzleProductsRepository },
    CategoriesService,
    ProductsService,
    OptionsService,
    VariantsService,
    StockService,
    ImagesService,
    StockHistoryService,
    PublicCatalogService,
  ],
  exports: [
    CategoriesService,
    CategoriesRepository,
    ProductsService,
    StockService,
  ],
})
export class CatalogModule {}
