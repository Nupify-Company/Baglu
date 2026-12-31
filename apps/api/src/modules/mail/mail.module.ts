import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/env.validation.js';
import { LoggingMailer } from './logging-mailer.js';
import { Mailer } from './mailer.js';
import { SmtpMailer } from './smtp-mailer.js';

@Global()
@Module({
  providers: [
    {
      provide: Mailer,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Environment, true>): Mailer =>
        config.get('SMTP_URL', { infer: true })
          ? new SmtpMailer(config)
          : new LoggingMailer(),
    },
  ],
  exports: [Mailer],
})
export class MailModule {}
