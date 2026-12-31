export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Sends e-mail. The rest of the application only talks to this contract, so
 * the provider (any SMTP service today) can change without touching it.
 */
export abstract class Mailer {
  abstract send(message: MailMessage): Promise<void>;
}
