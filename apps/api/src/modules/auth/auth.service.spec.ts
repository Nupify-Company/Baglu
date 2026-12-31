import { UnauthorizedException } from '@nestjs/common';
import type {
  UserCredentials,
  UsersRepository,
} from '../users/repositories/users.repository.js';
import { AuthService, INVALID_CREDENTIALS_MESSAGE } from './auth.service.js';
import { Argon2PasswordHasher } from './argon2-password-hasher.js';

const passwords = new Argon2PasswordHasher();
const password = 'a-strong-password';
let user: UserCredentials;
let repository: {
  findCredentialsByEmail: ReturnType<typeof vi.fn>;
  markLoggedIn: ReturnType<typeof vi.fn>;
};
let service: AuthService;

beforeAll(async () => {
  user = {
    id: '8b5f4a6e-0d6e-4f3f-9d2c-1a2b3c4d5e6f',
    name: 'Owner',
    email: 'owner@example.com',
    passwordHash: await passwords.hash(password),
    isActive: true,
  };
});

beforeEach(() => {
  repository = {
    findCredentialsByEmail: vi.fn().mockResolvedValue(user),
    markLoggedIn: vi.fn().mockResolvedValue(undefined),
  };
  service = new AuthService(
    repository as unknown as UsersRepository,
    passwords,
  );
});

async function failure(email: string, pass: string) {
  const error = await service.validateCredentials(email, pass).catch((e) => e);
  expect(error).toBeInstanceOf(UnauthorizedException);
  return error as UnauthorizedException;
}

describe('AuthService.validateCredentials', () => {
  it('returns only id, name and e-mail, never the hash', async () => {
    const result = await service.validateCredentials(user.email, password);
    expect(result).toEqual({
      id: user.id,
      name: 'Owner',
      email: 'owner@example.com',
    });
    expect(JSON.stringify(result)).not.toContain('argon2');
    expect(repository.markLoggedIn).toHaveBeenCalledWith(user.id);
  });

  it('normalizes the e-mail before the lookup', async () => {
    await service.validateCredentials('  Owner@Example.COM ', password);
    expect(repository.findCredentialsByEmail).toHaveBeenCalledWith(
      'owner@example.com',
    );
  });

  it('gives the same generic error for wrong password, unknown e-mail and inactive user', async () => {
    const wrongPassword = await failure(user.email, 'wrong-password');

    repository.findCredentialsByEmail.mockResolvedValue(undefined);
    const unknownEmail = await failure('nobody@example.com', password);

    repository.findCredentialsByEmail.mockResolvedValue({
      ...user,
      isActive: false,
    });
    const inactive = await failure(user.email, password);

    for (const error of [wrongPassword, unknownEmail, inactive]) {
      expect(error.message).toBe(INVALID_CREDENTIALS_MESSAGE);
      expect(error.getResponse()).toEqual(wrongPassword.getResponse());
    }
    expect(repository.markLoggedIn).not.toHaveBeenCalled();
  });

  it('still runs a password verification when the account does not exist', async () => {
    repository.findCredentialsByEmail.mockResolvedValue(undefined);
    const verify = vi.spyOn(passwords, 'verify');
    await failure('nobody@example.com', password);
    expect(verify).toHaveBeenCalledTimes(1);
    verify.mockRestore();
  });
});
