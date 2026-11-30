import type { Redis } from 'ioredis';
import { WORKER_HEARTBEAT_KEY } from '../../config/redis';

export const HEARTBEAT_JOB_NAME = 'worker-heartbeat';
export const HEARTBEAT_INTERVAL_MS = 60_000;
/** The key expires on its own if the worker stops, so readiness reports it as missing. */
export const HEARTBEAT_TTL_SECONDS = 5 * 60;

/**
 * Records that a background worker is alive and processing jobs.
 * Surfaced by GET /health/ready as `checks.worker`.
 */
export async function recordWorkerHeartbeat(redis: Pick<Redis, 'set'>, now: Date = new Date()): Promise<string> {
  const timestamp = now.toISOString();
  await redis.set(WORKER_HEARTBEAT_KEY, timestamp, 'EX', HEARTBEAT_TTL_SECONDS);
  return timestamp;
}
