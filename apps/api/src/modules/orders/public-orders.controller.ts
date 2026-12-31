import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator.js';
import { CreateOrderDto, QuoteDto } from './dto/order.dto.js';
import {
  type PlacedOrder,
  type Quote,
  OrdersService,
} from './orders.service.js';

@Public()
@ApiTags('Public orders')
@Controller('public/stores/:storeSlug/orders')
export class PublicOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post('quote')
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ 'orders-ip': true })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Price the bag and check a coupon, without placing an order',
  })
  quote(
    @Param('storeSlug') storeSlug: string,
    @Body() dto: QuoteDto,
  ): Promise<Quote> {
    return this.orders.quote(storeSlug, dto);
  }

  @Post()
  @UseGuards(ThrottlerGuard)
  @SkipThrottle({ 'quote-ip': true })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Place an order without logging in',
    description:
      'Prices come from the catalog. The response carries the WhatsApp message and link to send the order to the store.',
  })
  place(
    @Param('storeSlug') storeSlug: string,
    @Body() dto: CreateOrderDto,
  ): Promise<PlacedOrder> {
    return this.orders.place(storeSlug, dto);
  }
}
