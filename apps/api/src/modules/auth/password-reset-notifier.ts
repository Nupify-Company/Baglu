import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface PasswordResetMessage {
  userId: string;
  email: string;
  name: string;
  token: string;
  expiresAt: Date;
}

/**
 * Delivers the reset token to the user. Swap the provider for a real mail
 * sender once an email service is chosen; the rest of the flow does not change.
 */
export abstract class PasswordResetNotifier {
  abstract send(message: PasswordResetMessage): Promise<void>;
}

/**
 * Placeholder until email delivery exists. It never writes the token to the log
 * in production, so a reset link cannot be read from log storage.
 */
@Injectable()
export class LoggingPasswordResetNotifier extends PasswordResetNotifier {
  private readonly logger = new Logger('PasswordReset');

  constructor(private readonly config: ConfigService) {
    super();
  }

  send(message: PasswordResetMessage): Promise<void> {
    if (this.config.get('NODE_ENV') === 'production') {
      this.logger.warn(
        `Reset requested for user ${message.userId}, but no email provider is configured`,
      );
    } else {
      this.logger.log(
        `Password reset token for user ${message.userId}: ${message.token}`,
      );
    }
    return Promise.resolve();
  }
}
