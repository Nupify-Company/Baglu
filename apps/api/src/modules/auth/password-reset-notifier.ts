import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/env.validation.js';
import { Mailer } from '../mail/mailer.js';

export interface PasswordResetMessage {
  userId: string;
  email: string;
  name: string;
  token: string;
  expiresAt: Date;
}

/** Delivers the reset token to the user. */
export abstract class PasswordResetNotifier {
  abstract send(message: PasswordResetMessage): Promise<void>;
}

/**
 * Sends the reset link by e-mail. The token travels in the fragment (after
 * the #), which browsers never send to a server, so it stays out of access
 * logs and Referer headers.
 */
@Injectable()
export class MailPasswordResetNotifier extends PasswordResetNotifier {
  constructor(
    private readonly mailer: Mailer,
    private readonly config: ConfigService<Environment, true>,
  ) {
    super();
  }

  send(message: PasswordResetMessage): Promise<void> {
    const base = this.config
      .get('ADMIN_APP_URL', { infer: true })
      .replace(/\/+$/, '');
    const link = `${base}/reset-password#token=${encodeURIComponent(message.token)}`;
    const minutes = Math.max(
      1,
      Math.round((message.expiresAt.getTime() - Date.now()) / 60_000),
    );
    return this.mailer.send({
      to: message.email,
      subject: 'Defina sua senha no Baglu',
      text: [
        `Olá, ${message.name}.`,
        '',
        'Use o link abaixo para definir uma nova senha. Ele vale por ' +
          `${minutes} minutos e só pode ser usado uma vez:`,
        '',
        link,
        '',
        'Se você não pediu isso, ignore esta mensagem: nada muda na sua conta.',
      ].join('\n'),
    });
  }
}

/**
 * Used while no SMTP server is configured. It logs the token only outside
 * production, so a reset link cannot be read from production log storage.
 */
@Injectable()
export class LoggingPasswordResetNotifier extends PasswordResetNotifier {
  private readonly logger = new Logger('PasswordReset');

  constructor(private readonly config: ConfigService<Environment, true>) {
    super();
  }

  send(message: PasswordResetMessage): Promise<void> {
    if (this.config.get('NODE_ENV', { infer: true }) === 'production') {
      this.logger.warn(
        `Reset requested for user ${message.userId}, but no SMTP server is configured`,
      );
    } else {
      this.logger.log(
        `Password reset token for user ${message.userId}: ${message.token}`,
      );
    }
    return Promise.resolve();
  }
}
