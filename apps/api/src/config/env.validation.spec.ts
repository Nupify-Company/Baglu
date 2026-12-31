import { validateEnv } from './env.validation.js';

// NODE_ENV has no default, so every case states one.
const validate = (config: Record<string, unknown>) =>
  validateEnv({ NODE_ENV: 'development', ...config });

const databaseUrl = 'postgresql://fixture:fixture@localhost/vitraflow';

it('refuses to start without NODE_ENV, so production is never taken for development', () => {
  expect(() => validateEnv({ DATABASE_URL: databaseUrl })).toThrow(/NODE_ENV/);
  expect(() =>
    validateEnv({ DATABASE_URL: databaseUrl, NODE_ENV: 'staging' }),
  ).toThrow(/NODE_ENV/);
});

it('provides typed defaults for local development', () => {
  expect(validate({ DATABASE_URL: databaseUrl })).toEqual({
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
    STORAGE_DRIVER: 'local',
    S3_REGION: 'auto',
    S3_FORCE_PATH_STYLE: false,
    MAIL_FROM: 'Baglu <no-reply@localhost>',
    ADMIN_APP_URL: 'http://localhost:3001',
  });
});

it('parses the port and normalizes whitespace in the origin list', () => {
  expect(
    validate({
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
    validate({ DATABASE_URL: databaseUrl, CORS_ORIGINS: '' }).CORS_ORIGINS,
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
  expect(() => validate({ DATABASE_URL: databaseUrl, ...override })).toThrow(
    `Invalid environment configuration: ${Object.keys(override)[0]}`,
  );
});

describe('https in production', () => {
  const production = {
    DATABASE_URL: databaseUrl,
    NODE_ENV: 'production',
    ADMIN_APP_URL: 'https://app.example.com',
    STORAGE_PUBLIC_URL: 'https://cdn.example.com',
    CORS_ORIGINS: 'https://app.example.com',
  };

  it('accepts https addresses', () => {
    expect(() => validate(production)).not.toThrow();
  });

  it.each(['ADMIN_APP_URL', 'STORAGE_PUBLIC_URL', 'CORS_ORIGINS'])(
    'refuses plain http in %s',
    (key) => {
      expect(() =>
        validate({ ...production, [key]: 'http://app.example.com' }),
      ).toThrow(new RegExp(key));
    },
  );

  it('refuses one plain http origin among several', () => {
    expect(() =>
      validate({
        ...production,
        CORS_ORIGINS: 'https://app.example.com,http://admin.example.com',
      }),
    ).toThrow(/CORS_ORIGINS/);
  });

  it('allows plain http on this machine, and anywhere outside production', () => {
    expect(() =>
      validate({
        ...production,
        ADMIN_APP_URL: 'http://localhost:3001',
        STORAGE_PUBLIC_URL: 'http://127.0.0.1:3000/media',
        CORS_ORIGINS: 'http://localhost:3001',
      }),
    ).not.toThrow();
    expect(() =>
      validate({
        ...production,
        NODE_ENV: 'development',
        ADMIN_APP_URL: 'http://app.example.com',
      }),
    ).not.toThrow();
  });
});

describe('the S3 storage driver', () => {
  const base = { DATABASE_URL: databaseUrl, STORAGE_DRIVER: 's3' };

  it('asks for the bucket and the keys', () => {
    expect(() => validate(base)).toThrow(/S3_BUCKET/);
    expect(() => validate({ ...base, S3_BUCKET: 'media' })).toThrow(
      /S3_ACCESS_KEY_ID/,
    );
  });

  it('accepts a complete setup', () => {
    const env = validate({
      ...base,
      S3_BUCKET: 'media',
      S3_ACCESS_KEY_ID: 'id',
      S3_SECRET_ACCESS_KEY: 'secret',
      S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
      S3_FORCE_PATH_STYLE: 'true',
    });
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
    expect(env.STORAGE_DRIVER).toBe('s3');
  });

  it('is not needed for local storage', () => {
    expect(() => validate({ DATABASE_URL: databaseUrl })).not.toThrow();
  });
});
