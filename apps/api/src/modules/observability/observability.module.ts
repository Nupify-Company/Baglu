import { Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ErrorRecordingFilter } from './error-recording.filter.js';
import { ErrorTracker } from './error-tracker.js';
import { TelemetryService } from './telemetry.service.js';

@Global()
@Module({
  providers: [
    ErrorTracker,
    TelemetryService,
    { provide: APP_FILTER, useClass: ErrorRecordingFilter },
  ],
  exports: [ErrorTracker, TelemetryService],
})
export class ObservabilityModule {}
