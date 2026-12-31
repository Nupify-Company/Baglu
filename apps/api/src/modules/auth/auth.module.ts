import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, type ThrottlerStorage } from '@nestjs/throttler';
import { Mailer } from '../mail/mailer.js';
import type { Environment } from '../../config/env.validation.js';
import { THROTTLER_STORAGE } from '../valkey/valkey.module.js';
import { UsersModule } from '../users/users.module.js';
import { AuthGuard } from './auth.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginOriginGuard, OriginGuard } from './origin.guard.js';
import {
  LoggingPasswordResetNotifier,
  MailPasswordResetNotifier,
  PasswordResetNotifier,
} from './password-reset-notifier.js';
import { DrizzlePasswordResetRepository } from './repositories/drizzle-password-reset.repository.js';
import { DrizzleSessionsRepository } from './repositories/drizzle-sessions.repository.js';
import { PasswordResetRepository } from './repositories/password-reset.repository.js';
import { PasswordResetService } from './password-reset.service.js';
import { Argon2PasswordHasher } from './argon2-password-hasher.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionCookies } from './session-cookies.js';
import { SessionService } from './session.service.js';
import { SessionsRepository } from './repositories/sessions.repository.js';

const LOGIN_WINDOW_MS = 60_000;

function loginAccountKey(req: Record<string, unknown>): string {
  const body = req.body as { email?: unknown } | undefined;
  const email =
    typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  return `${String(req.ip)}:${email}`;
}

@Module({
  imports: [
    UsersModule,
    ThrottlerModule.forRootAsync({
      inject: [THROTTLER_STORAGE],
      useFactory: (storage: ThrottlerStorage) => ({
        storage,
        throttlers: [
          // Any login attempts from one address.
          { name: 'login-ip', ttl: LOGIN_WINDOW_MS, limit: 20 },
          // Repeated guesses against one account from one address.
          {
            name: 'login-account',
            ttl: LOGIN_WINDOW_MS,
            limit: 5,
            getTracker: loginAccountKey,
          },
        ],
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    { provide: PasswordHasher, useClass: Argon2PasswordHasher },
    SessionService,
    { provide: SessionsRepository, useClass: DrizzleSessionsRepository },
    SessionCookies,
    OriginGuard,
    LoginOriginGuard,
    PasswordResetService,
    {
      provide: PasswordResetRepository,
      useClass: DrizzlePasswordResetRepository,
    },
    {
      provide: PasswordResetNotifier,
      inject: [ConfigService, Mailer],
      useFactory: (
        config: ConfigService<Environment, true>,
        mailer: Mailer,
      ): PasswordResetNotifier =>
        config.get('SMTP_URL', { infer: true })
          ? new MailPasswordResetNotifier(mailer, config)
          : new LoggingPasswordResetNotifier(config),
    },
    // Default deny: every route is private unless it is marked @Public().
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
  exports: [
    PasswordHasher,
    SessionService,
    SessionCookies,
    PasswordResetService,
  ],
})
export class AuthModule {}
