import {
  Controller,
  Get,
  Header,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../../../common/decorators/public.decorator.js';
import type { Page } from '../../../common/http/pagination.js';
import { PublicProductsQueryDto } from './dto/public-catalog.dto.js';
import {
  type PublicProduct,
  type PublicProductSummary,
  type PublicStore,
  PublicCatalogService,
} from './public-catalog.service.js';

// Anonymous reads of one store's storefront. Short shared caching is fine:
// nothing here depends on who is asking.
const CACHE = 'public, max-age=30, s-maxage=60';

@Public()
@UseGuards(ThrottlerGuard)
@ApiTags('Public catalog')
@Controller('public/stores/:storeSlug')
export class PublicCatalogController {
  constructor(private readonly catalog: PublicCatalogService) {}

  @Get()
  @Header('Cache-Control', CACHE)
  @ApiOperation({ summary: 'Store identity, contact, appearance and banners' })
  store(@Param('storeSlug') storeSlug: string): Promise<PublicStore> {
    return this.catalog.getStore(storeSlug);
  }

  @Get('categories')
  @Header('Cache-Control', CACHE)
  categories(@Param('storeSlug') storeSlug: string) {
    return this.catalog.listCategories(storeSlug);
  }

  @Get('products')
  @Header('Cache-Control', CACHE)
  @ApiOperation({ summary: 'Published products, with search and filters' })
  products(
    @Param('storeSlug') storeSlug: string,
    @Query() query: PublicProductsQueryDto,
  ): Promise<Page<PublicProductSummary>> {
    return this.catalog.listProducts(storeSlug, query);
  }

  @Get('products/:productSlug')
  @Header('Cache-Control', CACHE)
  @ApiOperation({
    summary: 'One published product with its options, variants and images',
  })
  product(
    @Param('storeSlug') storeSlug: string,
    @Param('productSlug') productSlug: string,
  ): Promise<PublicProduct> {
    return this.catalog.getProduct(storeSlug, productSlug);
  }
}
