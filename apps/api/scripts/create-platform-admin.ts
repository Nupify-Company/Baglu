import { HttpException } from '@nestjs/common';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
import { PlatformAuthService } from '../src/modules/platform/platform-auth.service.js';

const { values } = parseArgs({
  options: {
    email: { type: 'string' },
    name: { type: 'string' },
    reissue: { type: 'boolean' },
  },
});

if (!values.email || (!values.name && !values.reissue)) {
  console.error(
    'Usage: --email <address> --name <full name>\n' +
      '   or: --email <address> --reissue   (new token for an account not enrolled yet)',
  );
  process.exit(1);
}

const app = await NestFactory.createApplicationContext(AppModule, {
  logger: ['error', 'warn'],
});
try {
  const service = app.get(PlatformAuthService);
  const { token } = values.reissue
    ? await service.reissueEnrollment(values.email)
    : await service.createAdmin(values.email, values.name!);
  console.log(
    `Enrollment token for ${values.email} (valid for 24 hours, works once):\n${token}\n` +
      'Give it to that person only. They finish enrollment at POST /platform/auth/enroll.',
  );
} catch (error) {
  console.error(
    error instanceof HttpException && error.getStatus() < 500
      ? error.message
      : 'Could not create the platform account.',
  );
  process.exitCode = 1;
} finally {
  await app.close();
}
