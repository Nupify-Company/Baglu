import { Global, Module } from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { ValkeyService } from './valkey.service.js';
import { ValkeyThrottlerStorage } from './valkey-throttler.storage.js';

/** Where the throttler keeps its counters: Valkey when it is configured. */
export const THROTTLER_STORAGE = Symbol('THROTTLER_STORAGE');

@Global()
@Module({
  providers: [
    ValkeyService,
    {
      provide: THROTTLER_STORAGE,
      inject: [ValkeyService],
      useFactory: (valkey: ValkeyService) =>
        valkey.client
          ? new ValkeyThrottlerStorage(valkey.client)
          : new ThrottlerStorageService(),
    },
  ],
  exports: [ValkeyService, THROTTLER_STORAGE],
})
export class ValkeyModule {}
