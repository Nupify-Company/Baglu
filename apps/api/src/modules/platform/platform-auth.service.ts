import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { Environment } from '../../config/env.validation.js';
import { AuditService } from '../audit/audit.service.js';
import { PasswordService } from '../auth/password.service.js';
import { hashToken } from '../auth/session.service.js';
import { TenantDatabase } from '../tenancy/tenant-database.service.js';
import { IDLE_MS } from './platform-session.service.js';
import {
  DuplicatePlatformAdminError,
  PlatformAdminsRepository,
} from './repositories/platform-admins.repository.js';
import {
  decryptSecret,
  encryptSecret,
  newSecret,
  otpauthUri,
  verifyCode,
} from './totp.js';

export const INVALID_LOGIN = 'Invalid credentials';
const ABSOLUTE_MS = 8 * 60 * 60_000;
export const ENROLLMENT_TTL_MS = 24 * 60 * 60_000;

export interface IssuedPlatformSession {
  token: string;
  expiresAt: Date;
}

@Injectable()
export class PlatformAuthService {
  // A real hash, so unknown addresses cost the same time as known ones.
  private dummyHash?: Promise<string>;

  constructor(
    private readonly admins: PlatformAdminsRepository,
    private readonly tenants: TenantDatabase,
    private readonly config: ConfigService<Environment, true>,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
  ) {}

  /** Used by the CLI: creates the account and returns the one-time token. */
  async createAdmin(email: string, name: string): Promise<{ token: string }> {
    const token = randomBytes(32).toString('base64url');
    try {
      await this.admins.create({
        email: email.trim().toLowerCase(),
        name: name.trim(),
        enrollmentTokenHash: hashToken(token),
        enrollmentExpiresAt: new Date(Date.now() + ENROLLMENT_TTL_MS),
      });
    } catch (error) {
      if (error instanceof DuplicatePlatformAdminError)
        throw new ConflictException('That e-mail already has an account');
      throw error;
    }
    return { token };
  }

  /** Issues a fresh token for an account that is not enrolled yet. */
  async reissueEnrollment(email: string): Promise<{ token: string }> {
    const token = randomBytes(32).toString('base64url');
    const found = await this.admins.reissueEnrollment(
      email.trim().toLowerCase(),
      hashToken(token),
      new Date(Date.now() + ENROLLMENT_TTL_MS),
    );
    if (!found) {
      throw new ConflictException(
        'No account waiting for enrollment with that e-mail',
      );
    }
    return { token };
  }

  /** Step 1: the token proves the invitation; the person chooses a password. */
  async enroll(email: string, token: string, password: string) {
    const key = this.key();
    const admin = await this.admins.findByEmail(email);
    const stored = admin?.enrollmentTokenHash;
    const given = hashToken(token);
    const ok =
      !!admin &&
      admin.isActive &&
      !!stored &&
      stored.length === given.length &&
      timingSafeEqual(Buffer.from(stored), Buffer.from(given)) &&
      !!admin.enrollmentExpiresAt &&
      admin.enrollmentExpiresAt > new Date() &&
      !admin.mfaConfirmedAt;
    if (!ok) throw new UnauthorizedException('Invalid or expired enrollment');

    const secret = newSecret();
    const done = await this.admins.completeEnrollment(
      admin.id,
      stored,
      await this.passwords.hash(password),
      encryptSecret(secret, key),
    );
    if (!done) throw new UnauthorizedException('Invalid or expired enrollment');
    return { secret, otpauthUri: otpauthUri(admin.email, secret) };
  }

  /** Step 2: a code from the authenticator proves it was set up. */
  async confirmEnrollment(email: string, password: string, code: string) {
    const admin = await this.checkPasswordAndCode(email, password, code, {
      allowUnconfirmed: true,
    });
    if (admin.confirmed) throw new UnauthorizedException(INVALID_LOGIN);
    await this.admins.confirmMfa(admin.id);
    await this.recordAsAdmin(admin, 'platform.mfa.enrolled');
  }

  async login(
    email: string,
    password: string,
    code: string,
  ): Promise<
    IssuedPlatformSession & {
      admin: { id: string; email: string; name: string };
    }
  > {
    const admin = await this.checkPasswordAndCode(email, password, code, {
      allowUnconfirmed: false,
    });
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const idleExpiresAt = new Date(now + IDLE_MS);
    await this.admins.createSession({
      adminId: admin.id,
      tokenHash: hashToken(token),
      idleExpiresAt,
      absoluteExpiresAt: new Date(now + ABSOLUTE_MS),
    });
    await this.recordAsAdmin(admin, 'platform.login');
    return {
      token,
      expiresAt: idleExpiresAt,
      admin: { id: admin.id, email: admin.email, name: admin.name },
    };
  }

  async logout(sessionId: string): Promise<void> {
    await this.admins.revokeSession(sessionId);
  }

  /** Housekeeping for expired sessions. */
  async purgeExpired(): Promise<void> {
    await this.admins.purgeExpiredSessions();
  }

  private recordAsAdmin(
    admin: { id: string; email: string },
    action: string,
  ): Promise<void> {
    return this.tenants.run({ platformAdminId: admin.id }, (tx) =>
      this.audit.record(tx, {
        actor: { type: 'PLATFORM_ADMIN', id: admin.id, label: admin.email },
        action,
      }),
    );
  }

  private key(): Buffer {
    const value = this.config.get('PLATFORM_MFA_KEY', { infer: true });
    if (!value)
      throw new ServiceUnavailableException(
        'The platform panel is not configured',
      );
    return Buffer.from(value, 'base64');
  }

  private async checkPasswordAndCode(
    email: string,
    password: string,
    code: string,
    options: { allowUnconfirmed: boolean },
  ) {
    const key = this.key();
    const admin = await this.admins.findByEmail(email);
    this.dummyHash ??= this.passwords.hash(randomBytes(16).toString('hex'));
    const passwordOk = await this.passwords.verify(
      admin?.passwordHash ?? (await this.dummyHash),
      password,
    );
    const usable =
      !!admin &&
      passwordOk &&
      admin.isActive &&
      !!admin.mfaSecretEncrypted &&
      (options.allowUnconfirmed || !!admin.mfaConfirmedAt);
    if (!usable) throw new UnauthorizedException(INVALID_LOGIN);

    let step: number | null = null;
    try {
      step = verifyCode(decryptSecret(admin.mfaSecretEncrypted!, key), code);
    } catch {
      step = null;
    }
    if (step === null) throw new UnauthorizedException(INVALID_LOGIN);
    // A code works once: the step must be newer than the last one accepted.
    if (!(await this.admins.acceptMfaStep(admin.id, step))) {
      throw new UnauthorizedException(INVALID_LOGIN);
    }
    return {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      confirmed: !!admin.mfaConfirmedAt,
    };
  }
}
