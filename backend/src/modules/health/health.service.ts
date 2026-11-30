import type { Redis } from 'ioredis';
import { pingDatabase } from '../../config/database';
import { env } from '../../config/env';
import { getRedis, pingRedis, WORKER_HEARTBEAT_KEY } from '../../config/redis';

export type DependencyStatus = 'up' | 'down' | 'not_configured';

export interface DependencyCheck {
  status: DependencyStatus;
  latencyMs?: number;
  error?: string;
}

export interface WorkerCheck {
  /** `missing`: no heartbeat recorded recently, i.e. no background worker is running. */
  status: 'up' | 'stale' | 'missing' | 'unknown';
  lastHeartbeatAt: string | null;
}

export interface ReadinessReport {
  /** ok: all dependencies up; degraded: serving, but Redis is down; unavailable: MongoDB is down. */
  status: 'ok' | 'degraded' | 'unavailable';
  version: string;
  checks: { mongodb: DependencyCheck; redis: DependencyCheck; worker: WorkerCheck };
}

/** A heartbeat older than this is reported as stale (the worker writes one every minute). */
const HEARTBEAT_STALE_AFTER_MS = 3 * 60_000;

async function check(probe: () => Promise<number>): Promise<DependencyCheck> {
  try {
    return { status: 'up', latencyMs: await probe() };
  } catch (err) {
    return { status: 'down', error: err instanceof Error ? err.message : 'Unknown error' };
  }
}

async function checkWorker(redis: Redis | null, redisStatus: DependencyStatus, now: Date): Promise<WorkerCheck> {
  if (!redis || redisStatus !== 'up') return { status: 'unknown', lastHeartbeatAt: null };
  try {
    const value = await redis.get(WORKER_HEARTBEAT_KEY);
    if (!value) return { status: 'missing', lastHeartbeatAt: null };
    const age = now.getTime() - new Date(value).getTime();
    return { status: age <= HEARTBEAT_STALE_AFTER_MS ? 'up' : 'stale', lastHeartbeatAt: value };
  } catch {
    return { status: 'unknown', lastHeartbeatAt: null };
  }
}

/**
 * Readiness is driven by MongoDB only: the API can still serve reads while Redis is down,
 * so a Redis outage degrades the status without taking the instance out of rotation.
 */
export async function getReadiness(now: Date = new Date()): Promise<ReadinessReport> {
  const redisClient = getRedis();
  const [mongodb, redis] = await Promise.all([
    check(() => pingDatabase(2000)),
    redisClient ? check(() => pingRedis(redisClient, 1000)) : Promise.resolve<DependencyCheck>({ status: 'not_configured' }),
  ]);
  const worker = await checkWorker(redisClient, redis.status, now);

  const status = mongodb.status !== 'up' ? 'unavailable' : redis.status === 'down' ? 'degraded' : 'ok';
  return { status, version: env.APP_VERSION, checks: { mongodb, redis, worker } };
}
