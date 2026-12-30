import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { UsersModule } from '../users/users.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';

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
    ThrottlerModule.forRoot({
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
  ],
  controllers: [AuthController],
  providers: [AuthService, PasswordService],
  exports: [PasswordService],
})
export class AuthModule {}
