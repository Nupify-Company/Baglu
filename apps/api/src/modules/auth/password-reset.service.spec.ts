import { BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PasswordResetMessage } from './password-reset-notifier.js';
import type { PasswordResetRepository } from './repositories/password-reset.repository.js';
import { PasswordResetService } from './password-reset.service.js';
import { Argon2PasswordHasher } from './argon2-password-hasher.js';
import { hashToken } from './session.service.js';
import type { UsersRepository } from '../users/repositories/users.repository.js';

const user = {
  id: 'u1',
  name: 'Owner',
  email: 'owner@example.com',
  passwordHash: 'x',
  isActive: true,
};

function build(
  found: typeof user | undefined | null = user,
  send?: (message: PasswordResetMessage) => Promise<void>,
) {
  const created: { userId: string; hash: string; expiresAt: Date }[] = [];
  const sent: PasswordResetMessage[] = [];
  const consume = vi.fn().mockResolvedValue(true);
  const service = new PasswordResetService(
    {
      findCredentialsByEmail: async () => found ?? undefined,
    } as unknown as UsersRepository,
    {
      create: async (userId: string, hash: string, expiresAt: Date) => {
        created.push({ userId, hash, expiresAt });
      },
      consume,
    } as unknown as PasswordResetRepository,
    new Argon2PasswordHasher(),
    {
      send:
        send ??
        (async (message: PasswordResetMessage) => {
          sent.push(message);
        }),
    },
    new ConfigService({ PASSWORD_RESET_TTL_SECONDS: 600 }) as never,
  );
  return { service, created, sent, consume };
}

describe('requesting a reset', () => {
  it('stores only the digest of the token it sends', async () => {
    const { service, created, sent } = build();
    await service.request('owner@example.com');
    expect(sent).toHaveLength(1);
    expect(created).toHaveLength(1);
    expect(created[0].hash).toBe(hashToken(sent[0].token));
    expect(created[0].hash).not.toBe(sent[0].token);
    expect(sent[0].token.length).toBeGreaterThanOrEqual(40);
  });

  it('expires the token after the configured time', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    const { service, created } = build();
    await service.request('owner@example.com');
    expect(created[0].expiresAt.toISOString()).toBe('2030-01-01T00:10:00.000Z');
    vi.useRealTimers();
  });

  it('issues a different token every time', async () => {
    const { service, sent } = build();
    await service.request('owner@example.com');
    await service.request('owner@example.com');
    expect(sent[0].token).not.toBe(sent[1].token);
  });

  it('does nothing, and does not fail, for an unknown email', async () => {
    const { service, created, sent } = build(null);
    await expect(
      service.request('nobody@example.com'),
    ).resolves.toBeUndefined();
    expect(created).toEqual([]);
    expect(sent).toEqual([]);
  });

  it('does nothing for a deactivated account', async () => {
    const { service, sent } = build({ ...user, isActive: false });
    await service.request('owner@example.com');
    expect(sent).toEqual([]);
  });
});

describe('the time a request takes', () => {
  const slow = () => new Promise<void>((resolve) => setTimeout(resolve, 400));

  it('does not wait for a slow e-mail, so it looks the same with or without an account', async () => {
    const withAccount = build(user, slow);
    const withoutAccount = build(null, slow);
    const time = async (service: PasswordResetService) => {
      const started = Date.now();
      await service.request('someone@example.com');
      return Date.now() - started;
    };
    expect(await time(withAccount.service)).toBeLessThan(200);
    expect(await time(withoutAccount.service)).toBeLessThan(200);
  });

  it('does not fail, and does not log the token, when the e-mail cannot be sent', async () => {
    const lines: string[] = [];
    const spy = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation((message: unknown) => {
        lines.push(String(message));
      });
    let token = '';
    const { service } = build(user, async (message) => {
      token = message.token;
      throw new Error('smtp refused');
    });
    await expect(service.request('owner@example.com')).resolves.toBeUndefined();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('smtp refused');
    expect(lines[0]).not.toContain(token);
    spy.mockRestore();
  });
});

describe('resetting the password', () => {
  it('hashes the new password and consumes the token digest', async () => {
    const { service, consume } = build();
    await service.reset(
      'some-token-value-that-is-long',
      'a-brand-new-password',
    );
    const [tokenHash, passwordHash] = consume.mock.calls[0];
    expect(tokenHash).toBe(hashToken('some-token-value-that-is-long'));
    expect(passwordHash).toMatch(/^\$argon2id\$/);
    expect(passwordHash).not.toContain('a-brand-new-password');
  });

  it('rejects an unknown, used or expired token with a generic error', async () => {
    const { service, consume } = build();
    consume.mockResolvedValue(false);
    await expect(
      service.reset('some-token-value-that-is-long', 'a-brand-new-password'),
    ).rejects.toThrow(new BadRequestException('Invalid or expired token'));
  });
});
