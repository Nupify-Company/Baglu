import {
  type ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Public } from '../../common/decorators/public.decorator.js';
import { AuthGuard } from './auth.guard.js';
import { SessionCookies } from './session-cookies.js';
import type { SessionService } from './session.service.js';

const allowed = 'http://localhost:3001';
const session = {
  sessionId: 's1',
  user: { id: 'u1', name: 'Owner', email: 'owner@example.com' },
};

class PrivateController {
  handler() {}
}
class PublicHandlerController {
  @Public()
  handler() {}
}
@Public()
class PublicClassController {
  handler() {}
}

function request(overrides: Record<string, unknown> = {}) {
  return { method: 'GET', headers: {}, cookies: {}, ...overrides };
}

function context(
  controller: { prototype: { handler: () => void } },
  req: Record<string, unknown>,
) {
  return {
    getHandler: () => controller.prototype.handler,
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

let validate: ReturnType<typeof vi.fn>;
let guard: AuthGuard;

beforeEach(() => {
  validate = vi.fn().mockResolvedValue(session);
  const config = new ConfigService({
    CORS_ORIGINS: [allowed],
    NODE_ENV: 'test',
    API_PREFIX: 'api',
    API_VERSION: '1',
  }) as never;
  guard = new AuthGuard(
    new Reflector(),
    { validateAccessToken: validate } as unknown as SessionService,
    new SessionCookies(config),
    config,
  );
});

describe('public routes', () => {
  it.each([
    ['handler', PublicHandlerController],
    ['controller', PublicClassController],
  ])(
    'skip authentication when marked on the %s',
    async (_where, controller) => {
      await expect(
        guard.canActivate(context(controller, request())),
      ).resolves.toBe(true);
      expect(validate).not.toHaveBeenCalled();
    },
  );
});

describe('private routes', () => {
  it('reject a request with no credentials', async () => {
    await expect(
      guard.canActivate(context(PrivateController, request())),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(validate).not.toHaveBeenCalled();
  });

  it('reject an invalid or expired token', async () => {
    validate.mockResolvedValue(null);
    await expect(
      guard.canActivate(
        context(PrivateController, request({ cookies: { baglu_at: 'bad' } })),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      guard.canActivate(
        context(
          PrivateController,
          request({ headers: { authorization: 'Bearer bad' } }),
        ),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('ignore a malformed Authorization header', async () => {
    await expect(
      guard.canActivate(
        context(
          PrivateController,
          request({ headers: { authorization: 'Basic abc' } }),
        ),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('accept the session cookie and attach the authenticated session', async () => {
    const req = request({ cookies: { baglu_at: 'token' } });
    await expect(
      guard.canActivate(context(PrivateController, req)),
    ).resolves.toBe(true);
    expect(validate).toHaveBeenCalledWith('token');
    expect((req as { auth?: unknown }).auth).toEqual(session);
  });

  it('accept a bearer token, which needs no Origin check', async () => {
    const req = request({
      method: 'POST',
      headers: { authorization: 'Bearer token' },
    });
    await expect(
      guard.canActivate(context(PrivateController, req)),
    ).resolves.toBe(true);
    expect(validate).toHaveBeenCalledWith('token');
  });
});

describe('CSRF on cookie-authenticated requests', () => {
  const cookies = { baglu_at: 'token' };

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'require an allowed Origin for %s',
    async (method) => {
      await expect(
        guard.canActivate(
          context(PrivateController, request({ method, cookies })),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        guard.canActivate(
          context(
            PrivateController,
            request({
              method,
              cookies,
              headers: { origin: 'https://evil.example' },
            }),
          ),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        guard.canActivate(
          context(
            PrivateController,
            request({ method, cookies, headers: { origin: allowed } }),
          ),
        ),
      ).resolves.toBe(true);
    },
  );

  it.each(['GET', 'HEAD', 'OPTIONS'])(
    'do not require Origin for %s',
    async (method) => {
      await expect(
        guard.canActivate(
          context(PrivateController, request({ method, cookies })),
        ),
      ).resolves.toBe(true);
    },
  );
});
