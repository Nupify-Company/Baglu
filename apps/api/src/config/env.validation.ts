import { z } from 'zod';

const routeSegment = /^[a-z0-9][a-z0-9-]*$/i;

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  } catch {
    return false;
  }
}

const databaseUrlSchema = z.url({
  protocol: /^(postgres|postgresql)$/,
  hostname: /.+/,
});

const envSchema = z.object({
  // No default: forgetting it in production would otherwise start the server
  // in development mode (no Secure cookies, no HSTS, API docs open).
  NODE_ENV: z.enum(['development', 'production', 'test']),
  PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  API_PREFIX: z.string().regex(routeSegment).default('api'),
  API_VERSION: z.string().regex(routeSegment).default('1'),
  // Reverse proxies in front of the API whose X-Forwarded-For is believed
  // (0 = none: the socket address is the client). Wrong values let clients
  // forge their address and dodge rate limits.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  CORS_ORIGINS: z
    .string()
    .prefault('http://localhost:3000,http://localhost:3001')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    )
    .pipe(
      z.array(z.string().refine(isHttpOrigin, 'Expected an HTTP(S) origin')),
    ),
  DATABASE_URL: databaseUrlSchema,
  // Short-lived access token, rotating refresh token and a hard session limit.
  ACCESS_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(3_600)
    .default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(900)
    .max(2_592_000)
    .default(604_800),
  SESSION_MAX_AGE_SECONDS: z.coerce
    .number()
    .int()
    .min(3_600)
    .max(7_776_000)
    .default(2_592_000),
  // Where uploads go: local disk (development) or an S3-compatible bucket
  // (AWS S3, Cloudflare R2, MinIO). STORAGE_PUBLIC_URL is the public address
  // of the files in both cases.
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  S3_BUCKET: z.string().trim().min(1).optional(),
  S3_REGION: z.string().trim().min(1).default('auto'),
  // Leave unset for AWS; set for R2 (https://<account>.r2.cloudflarestorage.com) or MinIO.
  S3_ENDPOINT: z.url().optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  S3_ACCESS_KEY_ID: z.string().trim().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().trim().min(1).optional(),
  STORAGE_LOCAL_DIR: z.string().trim().min(1).default('.storage'),
  STORAGE_PUBLIC_URL: z
    .string()
    .trim()
    .url()
    .default('http://localhost:3000/media'),
  // Outgoing e-mail through any SMTP server, e.g. smtps://user:pass@host:465.
  // Unset: nothing is sent (reset links only appear in development logs).
  SMTP_URL: z.url({ protocol: /^smtps?$/, hostname: /.+/ }).optional(),
  MAIL_FROM: z.string().trim().min(3).default('Baglu <no-reply@localhost>'),
  // Where the admin panel lives; the reset link points here.
  ADMIN_APP_URL: z.url().default('http://localhost:3001'),
  // Shared state across API instances: rate limits and error counts. Unset:
  // each process keeps its own in memory (fine for one instance).
  VALKEY_URL: z.url({ protocol: /^rediss?$/, hostname: /.+/ }).optional(),
  // Orders a single address may place per minute through the public storefront.
  ORDER_RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .max(10_000)
    .default(10),
  // Reads of the public catalog a single address may make per minute.
  CATALOG_RATE_LIMIT_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .max(100_000)
    .default(240),
  // 32 random bytes, base64. Encrypts the platform team's authenticator
  // secrets. Without it the platform panel API is switched off.
  PLATFORM_MFA_KEY: z
    .string()
    .trim()
    .refine(
      (value) => Buffer.from(value, 'base64').length === 32,
      'Expected 32 bytes encoded as base64',
    )
    .optional(),
  // Base URL of an OpenTelemetry collector (OTLP over HTTP, e.g.
  // http://collector:4318). Unset: spans and metrics stay in the process.
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
  OTEL_SERVICE_NAME: z.string().trim().min(1).default('baglu-api'),
  PASSWORD_RESET_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(300)
    .max(86_400)
    .default(3_600),
  // Parent domain shared by the app and the API (e.g. .example.com). Leave
  // unset to issue host-only cookies.
  COOKIE_DOMAIN: z
    .string()
    .trim()
    .regex(/^\.?[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/i)
    .optional(),
});

// Plain http is only tolerated on this machine, so a production-mode run for a
// local test still works.
function isSecureOrigin(value: string): boolean {
  const url = new URL(value);
  return (
    url.protocol === 'https:' ||
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  );
}

const checkedSchema = envSchema.superRefine((env, ctx) => {
  if (env.NODE_ENV === 'production') {
    const addresses: [string, string[]][] = [
      ['ADMIN_APP_URL', [env.ADMIN_APP_URL]],
      ['STORAGE_PUBLIC_URL', [env.STORAGE_PUBLIC_URL]],
      ['CORS_ORIGINS', env.CORS_ORIGINS],
    ];
    for (const [key, values] of addresses) {
      if (!values.every(isSecureOrigin)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} must use https in production`,
        });
      }
    }
  }
  if (env.STORAGE_DRIVER !== 's3') return;
  for (const key of [
    'S3_BUCKET',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
  ] as const) {
    if (!env[key]) {
      ctx.addIssue({
        code: 'custom',
        path: [key],
        message: `${key} is required when STORAGE_DRIVER=s3`,
      });
    }
  }
});

export type Environment = z.output<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Environment {
  const result = checkedSchema.safeParse(config);
  if (!result.success) {
    const fields = [...new Set(result.error.issues.map(({ path }) => path[0]))];
    throw new Error(`Invalid environment configuration: ${fields.join(', ')}`);
  }
  return result.data;
}
