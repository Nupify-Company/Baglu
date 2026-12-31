import { randomBytes } from 'node:crypto';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Environment } from '../../config/env.validation.js';
import { UsersRepository } from '../users/repositories/users.repository.js';
import { PasswordResetNotifier } from './password-reset-notifier.js';
import { PasswordResetRepository } from './repositories/password-reset.repository.js';
import { PasswordHasher } from './password-hasher.js';
import { hashToken } from './session.service.js';

export const INVALID_RESET_TOKEN_MESSAGE = 'Invalid or expired token';

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly users: UsersRepository,
    private readonly tokens: PasswordResetRepository,
    private readonly passwords: PasswordHasher,
    private readonly notifier: PasswordResetNotifier,
    private readonly config: ConfigService<Environment, true>,
  ) {}

  /**
   * Always resolves the same way, whether or not the email belongs to an
   * account, so the endpoint cannot be used to discover registered emails.
   */
  async request(email: string): Promise<void> {
    const user = await this.users.findCredentialsByEmail(email);
    if (!user?.isActive) return;

    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(
      Date.now() +
        this.config.get('PASSWORD_RESET_TTL_SECONDS', { infer: true }) * 1000,
    );
    await this.tokens.create(user.id, hashToken(token), expiresAt);
    // Not awaited: sending takes far longer than finding nobody, and waiting
    // for it would show, by the response time, which e-mails have an account.
    void this.deliver({
      userId: user.id,
      email: user.email,
      name: user.name,
      token,
      expiresAt,
    });
  }

  /** A failed delivery is logged (never the token) and never reaches the caller. */
  private async deliver(
    message: Parameters<PasswordResetNotifier['send']>[0],
  ): Promise<void> {
    try {
      await this.notifier.send(message);
    } catch (error) {
      this.logger.error(
        `Could not deliver the reset link of user ${message.userId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /** Sets the new password and signs the account out everywhere. */
  async reset(token: string, newPassword: string): Promise<void> {
    const passwordHash = await this.passwords.hash(newPassword);
    const ok = await this.tokens.consume(
      hashToken(token),
      passwordHash,
      new Date(),
    );
    if (!ok) throw new BadRequestException(INVALID_RESET_TOKEN_MESSAGE);
  }
}
