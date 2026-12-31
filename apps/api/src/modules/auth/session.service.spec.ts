import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type NewSession,
  type SessionWithUser,
  type SessionsRepository,
  type TokenRotation,
} from './repositories/sessions.repository.js';
import { hashToken, SessionService } from './session.service.js';

interface Row extends SessionWithUser {
  accessTokenHash: string;
  refreshTokenHash: string;
  previousRefreshTokenHash: string | null;
}

/** In-memory stand-in with the same rotate/revoke semantics as the SQL. */
class FakeSessions {
  rows: Row[] = [];
  user = { name: 'Owner', email: 'owner@example.com', active: true };

  create(v: NewSession) {
    this.rows.push({
      id: `s${this.rows.length + 1}`,
      userId: v.userId,
      accessTokenHash: v.accessTokenHash,
      accessExpiresAt: v.accessExpiresAt,
      refreshTokenHash: v.refreshTokenHash,
      previousRefreshTokenHash: null,
      refreshExpiresAt: v.refreshExpiresAt,
      absoluteExpiresAt: v.absoluteExpiresAt,
      revokedAt: null,
      userName: this.user.name,
      userEmail: this.user.email,
      userIsActive: this.user.active,
    });
    return Promise.resolve();
  }
  private view(row?: Row) {
    return row && { ...row, userIsActive: this.user.active };
  }
  findByAccessTokenHash(h: string) {
    return Promise.resolve(
      this.view(this.rows.find((r) => r.accessTokenHash === h)),
    );
  }
  findByRefreshTokenHash(h: string) {
    return Promise.resolve(
      this.view(this.rows.find((r) => r.refreshTokenHash === h)),
    );
  }
  findIdByPreviousRefreshTokenHash(h: string) {
    return Promise.resolve(
      this.rows.find((r) => r.previousRefreshTokenHash === h)?.id,
    );
  }
  rotate(id: string, current: string, next: TokenRotation) {
    const row = this.rows.find(
      (r) => r.id === id && r.refreshTokenHash === current && !r.revokedAt,
    );
    if (!row) return Promise.resolve(false);
    Object.assign(row, next, { previousRefreshTokenHash: current });
    return Promise.resolve(true);
  }
  revoke(id: string) {
    const row = this.rows.find((r) => r.id === id);
    if (row && !row.revokedAt) row.revokedAt = new Date();
    return Promise.resolve();
  }
  revokeAllForUser(userId: string) {
    for (const r of this.rows)
      if (r.userId === userId) r.revokedAt = new Date();
    return Promise.resolve();
  }
}

const meta = { userAgent: 'vitest', ip: '127.0.0.1' };
let repo: FakeSessions;
let service: SessionService;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') });
  repo = new FakeSessions();
  service = new SessionService(
    repo as unknown as SessionsRepository,
    new ConfigService({
      ACCESS_TOKEN_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_SECONDS: 604_800,
      SESSION_MAX_AGE_SECONDS: 2_592_000,
    }) as never,
  );
});
afterEach(() => vi.useRealTimers());

const expectInvalid = (promise: Promise<unknown>) =>
  expect(promise).rejects.toBeInstanceOf(UnauthorizedException);

describe('createSession', () => {
  it('stores only digests of the tokens and sets the expirations', async () => {
    const issued = await service.createSession('u1', meta);
    const [row] = repo.rows;
    expect(row!.accessTokenHash).toBe(hashToken(issued.accessToken));
    expect(row!.refreshTokenHash).toBe(hashToken(issued.refreshToken));
    expect(JSON.stringify(repo.rows)).not.toContain(issued.accessToken);
    expect(JSON.stringify(repo.rows)).not.toContain(issued.refreshToken);
    expect(issued.accessExpiresAt.toISOString()).toBe(
      '2026-01-01T00:15:00.000Z',
    );
    expect(issued.refreshExpiresAt.toISOString()).toBe(
      '2026-01-08T00:00:00.000Z',
    );
    expect(row!.absoluteExpiresAt.toISOString()).toBe(
      '2026-01-31T00:00:00.000Z',
    );
  });
});

describe('refresh', () => {
  it('rotates both tokens and the old refresh token stops working', async () => {
    const first = await service.createSession('u1', meta);
    const { session, user } = await service.refresh(first.refreshToken, meta);
    expect(user).toEqual({
      id: 'u1',
      name: 'Owner',
      email: 'owner@example.com',
    });
    expect(session.refreshToken).not.toBe(first.refreshToken);
    expect(session.accessToken).not.toBe(first.accessToken);
    await expectInvalid(service.refresh(first.refreshToken, meta));
  });

  it('revokes the whole session when a replaced token is replayed', async () => {
    const first = await service.createSession('u1', meta);
    const second = (await service.refresh(first.refreshToken, meta)).session;
    await expectInvalid(service.refresh(first.refreshToken, meta));
    // The attacker's replay also killed the legitimate, newer token.
    await expectInvalid(service.refresh(second.refreshToken, meta));
    await expect(
      service.validateAccessToken(second.accessToken),
    ).resolves.toBeNull();
  });

  it('rejects an unknown token, an expired one and a revoked session', async () => {
    await expectInvalid(service.refresh('nope', meta));

    const expired = await service.createSession('u1', meta);
    vi.setSystemTime(new Date('2026-01-09T00:00:00Z'));
    await expectInvalid(service.refresh(expired.refreshToken, meta));

    const revoked = await service.createSession('u1', meta);
    await service.revokeByRefreshToken(revoked.refreshToken);
    await expectInvalid(service.refresh(revoked.refreshToken, meta));
  });

  it('never renews a session past its absolute limit', async () => {
    let session = await service.createSession('u1', meta);
    // Renew every 6 days up to day 24: the new token is capped at day 30.
    for (let day = 6; day <= 24; day += 6) {
      vi.setSystemTime(new Date(Date.UTC(2026, 0, 1 + day)));
      session = (await service.refresh(session.refreshToken, meta)).session;
    }
    expect(session.refreshExpiresAt.toISOString()).toBe(
      '2026-01-31T00:00:00.000Z',
    );
    vi.setSystemTime(new Date('2026-01-31T00:00:01Z'));
    await expectInvalid(service.refresh(session.refreshToken, meta));
  });

  it('refuses and revokes the session of a deactivated user', async () => {
    const issued = await service.createSession('u1', meta);
    repo.user.active = false;
    await expectInvalid(service.refresh(issued.refreshToken, meta));
    expect(repo.rows[0]!.revokedAt).not.toBeNull();
  });
});

describe('validateAccessToken', () => {
  it('accepts a live token and rejects expired, revoked and unknown ones', async () => {
    const issued = await service.createSession('u1', meta);
    await expect(
      service.validateAccessToken(issued.accessToken),
    ).resolves.toEqual({
      sessionId: 's1',
      user: { id: 'u1', name: 'Owner', email: 'owner@example.com' },
    });
    await expect(service.validateAccessToken('nope')).resolves.toBeNull();

    vi.setSystemTime(new Date('2026-01-01T00:15:01Z'));
    await expect(
      service.validateAccessToken(issued.accessToken),
    ).resolves.toBeNull();

    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    await service.revokeAllForUser('u1');
    await expect(
      service.validateAccessToken(issued.accessToken),
    ).resolves.toBeNull();
  });
});
