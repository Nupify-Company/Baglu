import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/env.validation.js';
import { LocalObjectStorage } from './local-object-storage.js';
import { ObjectStorage } from './object-storage.js';
import { S3ObjectStorage } from './s3-object-storage.js';

@Global()
@Module({
  providers: [
    {
      provide: ObjectStorage,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>): ObjectStorage =>
        config.get('STORAGE_DRIVER', { infer: true }) === 's3'
          ? new S3ObjectStorage(config)
          : new LocalObjectStorage(config),
    },
  ],
  exports: [ObjectStorage],
})
export class StorageModule {}
