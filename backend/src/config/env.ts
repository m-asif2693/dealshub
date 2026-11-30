import { z } from 'zod';

/**
 * Typed, validated runtime configuration.
 * The process refuses to start with an invalid configuration instead of failing later.
 */

const NODE_ENVS = ['development', 'test', 'staging', 'production'] as const;
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

/** Treats empty strings (e.g. `REDIS_URL=` in a .env file) as "not set". */
function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema.optional(),
  );
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(NODE_ENVS).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    HOST: z.string().min(1).default('0.0.0.0'),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    /** Build identifier (e.g. git SHA or release tag) reported by the health endpoints. */
    APP_VERSION: z.string().min(1).default('development'),

    FRONTEND_URL: z.url().default('http://localhost:3000'),
    CORS_ORIGINS: optional(z.string()),
    TRUST_PROXY: z.string().default('loopback'),

    MONGODB_URI: z
      .string({ error: 'MONGODB_URI is required' })
      .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must be a mongodb:// or mongodb+srv:// URI'),
    MONGODB_MAX_POOL_SIZE: z.coerce.number().int().positive().default(20),
    REDIS_URL: optional(
      z.string().regex(/^rediss?:\/\//, 'REDIS_URL must start with redis:// or rediss://'),
    ),

    INTERNAL_API_KEY: optional(
      z.string().min(32, 'INTERNAL_API_KEY must be at least 32 characters long'),
    ),

    RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),

    LOCATION_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),

    /** HMAC secret for access tokens (HS256). Never shared with the browser. */
    JWT_ACCESS_SECRET: z
      .string({ error: 'JWT_ACCESS_SECRET is required (generate one with: openssl rand -hex 32)' })
      .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    /** Absolute lifetime of a sign-in session (its refresh token rotates within it). */
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    /** Live deals not re-verified within this many days are marked stale (hidden as current offers). */
    DEAL_STALE_AFTER_DAYS: z.coerce.number().int().min(1).max(90).default(7),

    /**
     * Service credential of the Python collectors (`Authorization: Bearer <token>` on /scraping/*).
     * Unset: data collection is switched off (the endpoints answer 503).
     */
    COLLECTOR_API_TOKEN: optional(z.string().min(32, 'COLLECTOR_API_TOKEN must be at least 32 characters long')),
    /** A running collection that has not reported for this long is marked failed. */
    COLLECTOR_RUN_TIMEOUT_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(60),

    /** Where uploaded media (retailer logos) is stored: local disk or an S3-compatible bucket. */
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    LOCAL_STORAGE_DIR: z.string().min(1).default('uploads'),
    /** Public base URL of stored media. Defaults to the API's own media route for local storage. */
    MEDIA_PUBLIC_BASE_URL: optional(z.string().regex(/^(https?:\/\/|\/)/, 'Must be an absolute URL or start with /')),
    S3_BUCKET: optional(z.string().min(3)),
    S3_REGION: optional(z.string().min(2)),
    /** Only for S3-compatible services other than AWS (e.g. a local emulator). */
    S3_ENDPOINT: optional(z.url()),
    S3_FORCE_PATH_STYLE: z.stringbool().default(false),

    /**
     * Outgoing email (password reset; notifications in Phase 8).
     *   ses  - Amazon SES (credentials from the AWS provider chain, never from code)
     *   file - writes each message as JSON to MAIL_FILE_DIR (development and tests only)
     *   log  - logs that a message was sent, without its content (development only)
     *   none - email is switched off: password reset answers 503
     * Defaults: `file` in development and tests, `none` in staging and production.
     */
    MAIL_DRIVER: optional(z.enum(['ses', 'file', 'log', 'none'])),
    MAIL_FROM: z.string().min(3).default('DealsHub <no-reply@dealshub.local>'),
    MAIL_FILE_DIR: z.string().min(1).default('mail-outbox'),
    SES_REGION: optional(z.string().min(2)),
    /** Password reset links expire after this many minutes (single use). */
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(30),

    /**
     * Google sign-in (OpenID Connect, authorisation code flow with PKCE). All three or none:
     * without them, "Continue with Google" is not offered. The secret stays on the API.
     */
    GOOGLE_CLIENT_ID: optional(z.string().min(10)),
    GOOGLE_CLIENT_SECRET: optional(z.string().min(10)),
    /** The web app's callback, registered with Google, e.g. https://dealshub.ca/auth/google/callback. */
    GOOGLE_REDIRECT_URI: optional(z.url({ protocol: /^https?$/ })),
  })
  .superRefine((config, ctx) => {
    if (config.STORAGE_DRIVER === 's3') {
      for (const key of ['S3_BUCKET', 'S3_REGION', 'MEDIA_PUBLIC_BASE_URL'] as const) {
        if (!config[key]) {
          ctx.addIssue({ code: 'custom', path: [key], message: `${key} is required when STORAGE_DRIVER=s3` });
        }
      }
    }
    const google = [config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET, config.GOOGLE_REDIRECT_URI].filter(Boolean).length;
    if (google !== 0 && google !== 3) {
      ctx.addIssue({ code: 'custom', path: ['GOOGLE_CLIENT_ID'], message: 'Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI together' });
    }
    if (config.MAIL_DRIVER === 'ses' && !config.SES_REGION) {
      ctx.addIssue({ code: 'custom', path: ['SES_REGION'], message: 'SES_REGION is required when MAIL_DRIVER=ses' });
    }
    if (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') {
      if (config.MAIL_DRIVER === 'file' || config.MAIL_DRIVER === 'log') {
        ctx.addIssue({ code: 'custom', path: ['MAIL_DRIVER'], message: 'MAIL_DRIVER must be ses or none in staging and production' });
      }
      if (config.GOOGLE_REDIRECT_URI && !config.GOOGLE_REDIRECT_URI.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: ['GOOGLE_REDIRECT_URI'], message: 'GOOGLE_REDIRECT_URI must use https in staging and production' });
      }
      if (!config.REDIS_URL) {
        ctx.addIssue({
          code: 'custom',
          path: ['REDIS_URL'],
          message: 'REDIS_URL is required in staging and production',
        });
      }
      if (!config.INTERNAL_API_KEY) {
        ctx.addIssue({
          code: 'custom',
          path: ['INTERNAL_API_KEY'],
          message: 'INTERNAL_API_KEY is required in staging and production',
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export const env: Env = parseEnv(process.env);

export const isProductionLike = env.NODE_ENV === 'production' || env.NODE_ENV === 'staging';

/** Browser origins allowed by CORS: FRONTEND_URL plus any CORS_ORIGINS entries. */
export function getAllowedOrigins(config: Env = env): string[] {
  const origins = new Set<string>([new URL(config.FRONTEND_URL).origin]);
  for (const raw of (config.CORS_ORIGINS ?? '').split(',')) {
    const value = raw.trim();
    if (value) origins.add(new URL(value).origin);
  }
  return [...origins];
}

/**
 * Converts the TRUST_PROXY string into the value Express expects:
 * "true"/"false" -> boolean, "1" -> hop count, anything else -> subnet list.
 */
export function parseTrustProxy(value: string): boolean | number | string {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  if (/^\d+$/.test(normalized)) return Number(normalized);
  return value.trim();
}
