import { type DefaultJobOptions, Queue } from 'bullmq';
import type { Redis } from 'ioredis';

/** All BullMQ keys live under this prefix so they are easy to find and isolate in Redis. */
export const QUEUE_PREFIX = 'dealshub';

/**
 * Queues implemented so far. Each later phase adds its queue here (see docs/ARCHITECTURE.md,
 * "Background jobs"): data-collection (5), deal-lifecycle (4), price-tracking (7),
 * notifications/email/push (8).
 */
export const QueueNames = {
  /** Operational jobs: worker heartbeat now; data cleanup later. */
  MAINTENANCE: 'maintenance',
  /** Product catalogue upkeep: nightly duplicate scan (Phase 3). */
  CATALOGUE: 'catalogue',
  /** Deal lifecycle: expiry and staleness checks (Phase 4). */
  DEAL_LIFECYCLE: 'deal-lifecycle',
  /** Data collection: queue scheduled runs for the collectors, sweep stuck runs (Phase 5). */
  DATA_COLLECTION: 'data-collection',
  /** Shoppers' price tracking: evaluate trackings against verified prices (Phase 7). */
  PRICE_TRACKING: 'price-tracking',
} as const;

export type QueueName = (typeof QueueNames)[keyof typeof QueueNames];

/** Retries with exponential backoff; finished jobs are kept for a while for job history. */
export const DEFAULT_JOB_OPTIONS: DefaultJobOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5_000 },
  removeOnComplete: { age: 24 * 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600 },
};

export function createQueue(name: QueueName, connection: Redis): Queue {
  return new Queue(name, { connection, prefix: QUEUE_PREFIX, defaultJobOptions: DEFAULT_JOB_OPTIONS });
}
