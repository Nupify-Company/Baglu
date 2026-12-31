import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { Public } from '../../common/decorators/public.decorator.js';
import {
  TelemetryService,
  isPublicRoute,
} from '../observability/telemetry.service.js';
import { PlatformAuthGuard } from './platform-auth.guard.js';

class MetricsQueryDto {
  @IsOptional()
  @IsIn(['public', 'all'])
  scope: 'public' | 'all' = 'public';
}

@Public()
@UseGuards(PlatformAuthGuard)
@ApiTags('Platform')
@Controller('platform/metrics')
export class PlatformMetricsController {
  constructor(private readonly telemetry: TelemetryService) {}

  @Get()
  @ApiOperation({
    summary:
      'Rate, errors and p50/p95/p99 latency per route since the process started',
  })
  routes(@Query() query: MetricsQueryDto) {
    return {
      uptimeSeconds: this.telemetry.uptimeSeconds(),
      scope: query.scope,
      routes: this.telemetry.stats.snapshot(
        query.scope === 'all' ? () => true : isPublicRoute,
      ),
    };
  }
}
