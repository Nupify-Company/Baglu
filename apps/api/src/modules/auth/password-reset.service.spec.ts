import { BadRequestException } from '@nestjs/common';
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

function build(found: typeof user | undefined | null = user) {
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
      send: async (message: PasswordResetMessage) => {
        sent.push(message);
      },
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
