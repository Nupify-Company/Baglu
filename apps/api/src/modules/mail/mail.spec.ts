import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { MailPasswordResetNotifier } from '../auth/password-reset-notifier.js';
import { LoggingMailer } from './logging-mailer.js';
import type { MailMessage } from './mailer.js';
import { SmtpMailer } from './smtp-mailer.js';

const config = (values: Record<string, unknown>) =>
  new ConfigService(values) as never;

describe('SmtpMailer', () => {
  it('sends text from the configured address through the transport', async () => {
    const transport = createTransport({ jsonTransport: true });
    const mailer = new SmtpMailer(
      config({ SMTP_URL: 'smtp://x', MAIL_FROM: 'Baglu <a@b.test>' }),
      transport,
    );
    const spy = vi.spyOn(transport, 'sendMail');
    await mailer.send({ to: 'c@d.test', subject: 'Oi', text: 'corpo' });
    expect(spy).toHaveBeenCalledWith({
      from: 'Baglu <a@b.test>',
      to: 'c@d.test',
      subject: 'Oi',
      text: 'corpo',
    });
  });

  it('lets a transport failure reach the caller', async () => {
    const transport = createTransport({ jsonTransport: true });
    vi.spyOn(transport, 'sendMail').mockRejectedValue(new Error('refused'));
    const mailer = new SmtpMailer(
      config({ SMTP_URL: 'smtp://x', MAIL_FROM: 'a@b.test' }),
      transport,
    );
    await expect(
      mailer.send({ to: 'c@d.test', subject: 's', text: 't' }),
    ).rejects.toThrow('refused');
  });
});

describe('LoggingMailer', () => {
  it('resolves without exposing the body', async () => {
    await expect(
      new LoggingMailer().send({
        to: 'a@b.test',
        subject: 's',
        text: 'secret',
      }),
    ).resolves.toBeUndefined();
  });
});

describe('MailPasswordResetNotifier', () => {
  it('links to the admin panel with the token in the fragment', async () => {
    const sent: MailMessage[] = [];
    const notifier = new MailPasswordResetNotifier(
      {
        send: async (message: MailMessage) => {
          sent.push(message);
        },
      },
      config({ ADMIN_APP_URL: 'https://app.example.com/' }),
    );
    await notifier.send({
      userId: 'u1',
      email: 'maria@example.com',
      name: 'Maria',
      token: 'a+b/c=',
      expiresAt: new Date(Date.now() + 60 * 60_000),
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('maria@example.com');
    expect(sent[0]!.text).toContain(
      'https://app.example.com/reset-password#token=a%2Bb%2Fc%3D',
    );
    expect(sent[0]!.text).toContain('Maria');
    expect(sent[0]!.text).toMatch(/60 minutos/);
    expect(sent[0]!.text).not.toContain('?token');
  });
});
