import { Redis } from 'ioredis';
import { withTimeout } from '../utils/with-timeout';
import { env } from './env';
import { logger } from './logger';

/** Redis key the worker refreshes on every heartbeat job (see jobs/processors). */
export const WORKER_HEARTBEAT_KEY = 'dealshub:worker:heartbeat';

let sharedClient: Redis | null = null;

/**
 * Creates a Redis client.
 *
 * `bullmq: true` produces a client suitable for BullMQ queues/workers
 * (BullMQ requires `maxRetriesPerRequest: null` and an offline queue).
 * Other clients fail fast so request handlers never hang on a Redis outage.
 */
export function createRedisClient(name: string, options: { bullmq?: boolean } = {}): Redis {
  if (!env.REDIS_URL) {
    throw new Error('REDIS_URL is not configured');
  }
  const client = new Redis(env.REDIS_URL, {
    connectionName: `dealshub:${name}`,
    lazyConnect: !options.bullmq,
    maxRetriesPerRequest: options.bullmq ? null : 1,
    enableOfflineQueue: Boolean(options.bullmq),
    retryStrategy: (attempt) => Math.min(attempt * 500, 5_000),
  });
  // ioredis emits an error on every failed reconnect attempt; log at most once a minute.
  let lastLoggedAt = 0;
  client.on('error', (err: Error) => {
    const now = Date.now();
    if (now - lastLoggedAt < 60_000) return;
    lastLoggedAt = now;
    logger.warn({ connection: name, err: err.message }, 'Redis connection error (retrying)');
  });
  client.on('ready', () => {
    lastLoggedAt = 0;
  });
  return client;
}

/**
 * Initialises the API process's shared Redis client.
 * Redis is optional in development: without REDIS_URL the API still serves requests,
 * and readiness reports Redis as `not_configured`.
 */
export async function initRedis(): Promise<Redis | null> {
  if (!env.REDIS_URL) {
    logger.warn('REDIS_URL is not set: background jobs and Redis-backed features are disabled');
    return null;
  }
  sharedClient = createRedisClient('api');
  try {
    await sharedClient.connect();
    logger.info('Redis connected');
  } catch (err) {
    logger.error({ err }, 'Redis is unreachable at startup; the client will keep retrying');
  }
  return sharedClient;
}

export function getRedis(): Redis | null {
  return sharedClient;
}

export async function closeRedis(): Promise<void> {
  if (!sharedClient) return;
  const client = sharedClient;
  sharedClient = null;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}

/** Sends PING and returns the latency in milliseconds. */
export async function pingRedis(client: Redis, timeoutMs = 1000): Promise<number> {
  const startedAt = performance.now();
  await withTimeout(client.ping(), timeoutMs, 'Redis ping timed out');
  return Math.round(performance.now() - startedAt);
}
