import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import type { Environment } from '../../config/env.validation.js';
import { type MailMessage, Mailer } from './mailer.js';

/** Delivers through any SMTP server (SES, Resend, Brevo, Postmark, ...). */
@Injectable()
export class SmtpMailer extends Mailer {
  private readonly from: string;

  constructor(
    config: ConfigService<Environment, true>,
    private readonly transport: Transporter = createTransport(
      config.getOrThrow('SMTP_URL', { infer: true }),
    ),
  ) {
    super();
    this.from = config.getOrThrow('MAIL_FROM', { infer: true });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
    });
  }
}
