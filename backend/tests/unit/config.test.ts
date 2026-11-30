import { getAllowedOrigins, parseEnv, parseTrustProxy } from '../../src/config/env';
import { HEARTBEAT_TTL_SECONDS, recordWorkerHeartbeat } from '../../src/jobs/processors/heartbeat.processor';
import { WORKER_HEARTBEAT_KEY } from '../../src/config/redis';

const base = {
  MONGODB_URI: 'mongodb://127.0.0.1:27017/dealshub',
  JWT_ACCESS_SECRET: 'unit-test-jwt-secret-0123456789abcdef',
};

describe('parseEnv', () => {
  it('applies defaults for optional settings', () => {
    const config = parseEnv({ ...base });
    expect(config).toMatchObject({ NODE_ENV: 'development', PORT: 4000, RATE_LIMIT_MAX: 300 });
    expect(config.REDIS_URL).toBeUndefined();
  });

  it('requires a MongoDB URI', () => {
    expect(() => parseEnv({})).toThrow(/MONGODB_URI/);
    expect(() => parseEnv({ MONGODB_URI: 'postgres://nope' })).toThrow(/MONGODB_URI/);
  });

  it('treats empty strings as unset', () => {
    expect(parseEnv({ ...base, REDIS_URL: '', INTERNAL_API_KEY: '  ' }).REDIS_URL).toBeUndefined();
  });

  it('requires Redis and an internal API key in production', () => {
    expect(() => parseEnv({ ...base, NODE_ENV: 'production' })).toThrow(/REDIS_URL[\s\S]*INTERNAL_API_KEY/);
    expect(() =>
      parseEnv({
        ...base,
        NODE_ENV: 'production',
        REDIS_URL: 'redis://redis:6379',
        INTERNAL_API_KEY: 'x'.repeat(32),
      }),
    ).not.toThrow();
  });

  it('rejects short internal API keys', () => {
    expect(() => parseEnv({ ...base, INTERNAL_API_KEY: 'short' })).toThrow(/at least 32/);
  });

  it('requires a long JWT signing secret in every environment', () => {
    expect(() => parseEnv({ MONGODB_URI: base.MONGODB_URI })).toThrow(/JWT_ACCESS_SECRET is required/);
    expect(() => parseEnv({ ...base, JWT_ACCESS_SECRET: 'too-short' })).toThrow(/at least 32/);
  });

  it('defaults to local media storage and validates S3 settings', () => {
    expect(parseEnv({ ...base })).toMatchObject({ STORAGE_DRIVER: 'local', LOCAL_STORAGE_DIR: 'uploads', S3_FORCE_PATH_STYLE: false });
    expect(() => parseEnv({ ...base, STORAGE_DRIVER: 's3' })).toThrow(/S3_BUCKET[\s\S]*S3_REGION[\s\S]*MEDIA_PUBLIC_BASE_URL/);
    const s3 = parseEnv({
      ...base,
      STORAGE_DRIVER: 's3',
      S3_BUCKET: 'dealshub-media',
      S3_REGION: 'ca-central-1',
      MEDIA_PUBLIC_BASE_URL: 'https://media.example.com',
      S3_FORCE_PATH_STYLE: 'true',
    });
    expect(s3).toMatchObject({ STORAGE_DRIVER: 's3', S3_FORCE_PATH_STYLE: true });
  });
});

describe('parseTrustProxy', () => {
  it.each([
    ['true', true],
    ['false', false],
    ['1', 1],
    ['loopback', 'loopback'],
    ['10.0.0.0/8, loopback', '10.0.0.0/8, loopback'],
  ])('%p -> %p', (input, expected) => {
    expect(parseTrustProxy(input)).toEqual(expected);
  });
});

describe('getAllowedOrigins', () => {
  it('combines FRONTEND_URL with extra CORS origins', () => {
    const config = parseEnv({
      ...base,
      FRONTEND_URL: 'https://www.example.com/path',
      CORS_ORIGINS: 'https://admin.example.com, https://www.example.com',
    });
    expect(getAllowedOrigins(config)).toEqual(['https://www.example.com', 'https://admin.example.com']);
  });
});

describe('recordWorkerHeartbeat', () => {
  it('writes an expiring ISO timestamp', async () => {
    const set = jest.fn().mockResolvedValue('OK');
    const now = new Date('2026-11-25T12:00:00.000Z');
    await expect(recordWorkerHeartbeat({ set } as never, now)).resolves.toBe('2026-11-25T12:00:00.000Z');
    expect(set).toHaveBeenCalledWith(WORKER_HEARTBEAT_KEY, '2026-11-25T12:00:00.000Z', 'EX', HEARTBEAT_TTL_SECONDS);
  });
});
