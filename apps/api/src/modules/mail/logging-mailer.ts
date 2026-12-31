import { Injectable, Logger } from '@nestjs/common';
import { type MailMessage, Mailer } from './mailer.js';

/**
 * Used while no SMTP server is configured. It never writes the body, which
 * carries links and tokens, so they cannot be read from log storage.
 */
@Injectable()
export class LoggingMailer extends Mailer {
  private readonly logger = new Logger('Mail');

  send(message: MailMessage): Promise<void> {
    this.logger.warn(
      `No SMTP server is configured; not sending "${message.subject}"`,
    );
    return Promise.resolve();
  }
}
