import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { Public } from '../../common/decorators/public.decorator.js';
import { AuditQueryService } from '../audit/audit-query.service.js';
import {
  ChangePlanDto,
  ListAuditQueryDto,
  ListPlatformProductsQueryDto,
  ListPlatformStoresQueryDto,
  ReasonDto,
  StartImpersonationDto,
} from './dto/platform.dto.js';
import { PlatformAuthGuard } from './platform-auth.guard.js';
import { PlatformStoresService } from './platform-stores.service.js';

@Public()
@UseGuards(PlatformAuthGuard)
@ApiTags('Platform')
@Controller('platform')
export class PlatformStoresController {
  constructor(
    private readonly stores: PlatformStoresService,
    private readonly audit: AuditQueryService,
  ) {}

  @Get('stores')
  @ApiOperation({ summary: 'Every store, with status and plan' })
  list(
    @Req() request: FastifyRequest,
    @Query() query: ListPlatformStoresQueryDto,
  ) {
    return this.stores.list(request.platform!, query);
  }

  @Get('stores/:id')
  @ApiOperation({
    summary: 'One store with its health: orders, products, storage and errors',
  })
  get(@Req() request: FastifyRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.stores.get(request.platform!, id);
  }

  @Post('stores/:id/suspend')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Suspend a store: it leaves the storefront and its panel stops working',
  })
  suspend(
    @Req() request: FastifyRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    return this.stores.suspend(request.platform!, id, dto.reason);
  }

  @Post('stores/:id/reactivate')
  @HttpCode(HttpStatus.OK)
  reactivate(
    @Req() request: FastifyRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
  ) {
    return this.stores.reactivate(request.platform!, id, dto.reason);
  }

  @Patch('stores/:id/plan')
  changePlan(
    @Req() request: FastifyRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangePlanDto,
  ) {
    return this.stores.changePlan(request.platform!, id, dto.plan);
  }

  @Get('stores/:id/products')
  @ApiOperation({ summary: 'Products of a store, for moderation' })
  products(
    @Req() request: FastifyRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListPlatformProductsQueryDto,
  ) {
    return this.stores.listProducts(request.platform!, id, query);
  }

  @Post('stores/:id/products/:productId/take-down')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Hide a product and stop the store from publishing it again',
  })
  async takeDown(
    @Req() request: FastifyRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: ReasonDto,
  ): Promise<void> {
    await this.stores.moderate(
      request.platform!,
      id,
      productId,
      true,
      dto.reason,
    );
  }

  @Post('stores/:id/products/:productId/release')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Lift the take-down; the store decides when to publish again',
  })
  async release(
    @Req() request: FastifyRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: ReasonDto,
  ): Promise<void> {
    await this.stores.moderate(
      request.platform!,
      id,
      productId,
      false,
      dto.reason,
    );
  }

  @Post('stores/:id/impersonations')
  @ApiOperation({
    summary:
      'Open a read-only look into the store for up to 60 minutes. Then send GET requests to the store routes with X-Store-Id.',
  })
  startImpersonation(
    @Req() request: FastifyRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StartImpersonationDto,
  ) {
    return this.stores.startImpersonation(
      request.platform!,
      id,
      dto.reason,
      dto.minutes ?? 30,
    );
  }

  @Delete('impersonations/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async endImpersonation(
    @Req() request: FastifyRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    await this.stores.endImpersonation(request.platform!, id);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'The audit trail, newest first' })
  auditLogs(@Req() request: FastifyRequest, @Query() query: ListAuditQueryDto) {
    return this.audit.list(request.platform!.adminId, query);
  }
}
