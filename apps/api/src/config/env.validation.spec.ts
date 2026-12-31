import { validateEnv } from './env.validation.js';

const databaseUrl = 'postgresql://fixture:fixture@localhost/vitraflow';

it('provides typed defaults for local development', () => {
  expect(validateEnv({ DATABASE_URL: databaseUrl })).toEqual({
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: 3002,
    API_PREFIX: 'api',
    API_VERSION: '1',
    CORS_ORIGINS: ['http://localhost:3000', 'http://localhost:3001'],
    DATABASE_URL: databaseUrl,
    ACCESS_TOKEN_TTL_SECONDS: 900,
    REFRESH_TOKEN_TTL_SECONDS: 604_800,
    SESSION_MAX_AGE_SECONDS: 2_592_000,
    ORDER_RATE_LIMIT_PER_MINUTE: 10,
    CATALOG_RATE_LIMIT_PER_MINUTE: 240,
    OTEL_SERVICE_NAME: 'baglu-api',
    TRUST_PROXY_HOPS: 0,
    PASSWORD_RESET_TTL_SECONDS: 3_600,
    STORAGE_LOCAL_DIR: '.storage',
    STORAGE_PUBLIC_URL: 'http://localhost:3000/media',
    MAIL_FROM: 'Baglu <no-reply@localhost>',
    ADMIN_APP_URL: 'http://localhost:3001',
  });
});

it('parses the port and normalizes whitespace in the origin list', () => {
  expect(
    validateEnv({
      DATABASE_URL: databaseUrl,
      PORT: '8080',
      CORS_ORIGINS: ' https://admin.example.test, ,http://localhost:3001 ',
    }),
  ).toMatchObject({
    PORT: 8080,
    CORS_ORIGINS: ['https://admin.example.test', 'http://localhost:3001'],
  });
});

it('accepts an empty origin list to disable cross-origin access', () => {
  expect(
    validateEnv({ DATABASE_URL: databaseUrl, CORS_ORIGINS: '' }).CORS_ORIGINS,
  ).toEqual([]);
});

it.each([
  { DATABASE_URL: 'https://user:private-value@example.test' },
  { PORT: '65536' },
  { CORS_ORIGINS: '*' },
  { CORS_ORIGINS: 'https://example.test/path' },
  { API_PREFIX: 'api/v1' },
  { ACCESS_TOKEN_TTL_SECONDS: '5' },
  { COOKIE_DOMAIN: 'https://example.test' },
])('reports invalid field names without exposing values', (override) => {
  expect(() => validateEnv({ DATABASE_URL: databaseUrl, ...override })).toThrow(
    `Invalid environment configuration: ${Object.keys(override)[0]}`,
  );
});
