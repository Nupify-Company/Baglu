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
import { ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator.js';
import { CreateOrderDto } from './dto/order.dto.js';
import { type PlacedOrder, OrdersService } from './orders.service.js';

@Public()
@ApiTags('Public orders')
@Controller('public/stores/:storeSlug/orders')
export class PublicOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post()
  @UseGuards(ThrottlerGuard)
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
