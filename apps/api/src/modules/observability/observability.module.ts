import { Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ErrorRecordingFilter } from './error-recording.filter.js';
import { ErrorTracker } from './error-tracker.js';

@Global()
@Module({
  providers: [
    ErrorTracker,
    { provide: APP_FILTER, useClass: ErrorRecordingFilter },
  ],
  exports: [ErrorTracker],
})
export class ObservabilityModule {}
