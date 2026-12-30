import { HttpException } from '@nestjs/common';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
import {
  STORE_TYPES,
  StoreProvisioningService,
  type StoreType,
} from '../src/modules/stores/store-provisioning.service.js';

const { values } = parseArgs({
  options: {
    name: { type: 'string' },
    slug: { type: 'string' },
    type: { type: 'string' },
    'owner-name': { type: 'string' },
    'owner-email': { type: 'string' },
  },
});

const required = ['name', 'slug', 'type', 'owner-name', 'owner-email'] as const;
const missing = required.filter((key) => !values[key]);
if (missing.length > 0) {
  console.error(
    `Missing: ${missing.map((k) => `--${k}`).join(', ')}\n` +
      `--type is one of: ${STORE_TYPES.join(', ')}`,
  );
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: ['error', 'warn', 'log'],
});
try {
  const result = await app.get(StoreProvisioningService).provision({
    storeName: values.name!,
    slug: values.slug!,
    storeType: values.type as StoreType,
    ownerName: values['owner-name']!,
    ownerEmail: values['owner-email']!,
  });
  console.log(
    `Store ${result.slug} created (${result.storeId}). ` +
      (result.ownerCreated
        ? 'The owner will set a password through the reset link.'
        : 'The owner already had an account and keeps their password.'),
  );
} catch (error) {
  console.error(
    error instanceof HttpException && error.getStatus() < 500
      ? error.message
      : 'Store provisioning failed.',
  );
  process.exitCode = 1;
} finally {
  await app.close();
}
