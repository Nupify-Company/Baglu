import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CategoriesController } from './categories/categories.controller.js';
import { CategoriesService } from './categories/categories.service.js';
import { OptionsController } from './options/options.controller.js';
import { OptionsService } from './options/options.service.js';
import { StockController } from './stock/stock.controller.js';
import { StockService } from './stock/stock.service.js';
import { VariantsController } from './variants/variants.controller.js';
import { VariantsService } from './variants/variants.service.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsService } from './products/products.service.js';

@Module({
  imports: [TenancyModule],
  controllers: [
    CategoriesController,
    ProductsController,
    OptionsController,
    VariantsController,
    StockController,
  ],
  providers: [
    CategoriesService,
    ProductsService,
    OptionsService,
    VariantsService,
    StockService,
  ],
  exports: [CategoriesService, ProductsService, StockService],
})
export class CatalogModule {}
