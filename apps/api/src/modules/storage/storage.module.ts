import { Global, Module } from '@nestjs/common';
import { LocalObjectStorage } from './local-object-storage.js';
import { ObjectStorage } from './object-storage.js';

@Global()
@Module({
  providers: [{ provide: ObjectStorage, useClass: LocalObjectStorage }],
  exports: [ObjectStorage],
})
export class StorageModule {}
