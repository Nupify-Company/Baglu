import { randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { UsersRepository } from '../users/repositories/users.repository.js';
import { PasswordService } from './password.service.js';

/** The only user data that ever leaves the authentication layer. */
export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
}

export const INVALID_CREDENTIALS_MESSAGE = 'Invalid credentials';

@Injectable()
export class AuthService {
  // Verified against when the e-mail is unknown, so a missing account costs
  // the same time as a wrong password and cannot be told apart by latency.
  private readonly decoyHash: Promise<string>;

  constructor(
    private readonly users: UsersRepository,
    private readonly passwords: PasswordService,
  ) {
    this.decoyHash = this.passwords.hash(randomBytes(32).toString('hex'));
    this.decoyHash.catch(() => undefined);
  }

  async validateCredentials(
    email: string,
    password: string,
  ): Promise<AuthenticatedUser> {
    const user = await this.users.findCredentialsByEmail(
      email.trim().toLowerCase(),
    );
    const passwordMatches = await this.passwords.verify(
      user?.passwordHash ?? (await this.decoyHash),
      password,
    );

    // One error for unknown account, wrong password and inactive user.
    if (!user || !passwordMatches || !user.isActive) {
      throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
    }

    await this.users.markLoggedIn(user.id);
    return { id: user.id, name: user.name, email: user.email };
  }
}
