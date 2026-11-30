import '../config/load-env';
import { type Job, Worker } from 'bullmq';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { env } from '../config/env';
import { createLogger } from '../config/logger';
import { createRedisClient } from '../config/redis';
import {
  DUPLICATE_SCAN_JOB_NAME,
  DUPLICATE_SCAN_SCHEDULE,
  DUPLICATE_SCAN_SCHEDULER_ID,
  processDuplicateScan,
} from './processors/duplicate-scan.processor';
import {
  processQueueSourceRun,
  processReconcileSourceSchedules,
  processSweepCollectionRuns,
  QUEUE_SOURCE_RUN_JOB_NAME,
  RECONCILE_SOURCE_SCHEDULES_EVERY_MS,
  RECONCILE_SOURCE_SCHEDULES_JOB_NAME,
  SWEEP_COLLECTION_RUNS_EVERY_MS,
  SWEEP_COLLECTION_RUNS_JOB_NAME,
} from './processors/data-collection.processor';
import {
  EXPIRE_DEALS_EVERY_MS,
  EXPIRE_DEALS_JOB_NAME,
  MARK_STALE_DEALS_EVERY_MS,
  MARK_STALE_DEALS_JOB_NAME,
  processExpireDeals,
  processMarkStaleDeals,
} from './processors/deal-lifecycle.processor';
import { HEARTBEAT_INTERVAL_MS, HEARTBEAT_JOB_NAME, recordWorkerHeartbeat } from './processors/heartbeat.processor';
import {
  EVALUATE_PRICE_TRACKINGS_EVERY_MS,
  EVALUATE_PRICE_TRACKINGS_JOB_NAME,
  processEvaluatePriceTrackings,
} from './processors/price-tracking.processor';
import { createQueue, QUEUE_PREFIX, QueueNames } from './queues';

/**
 * Background worker process (run separately from the API: `npm run dev:worker`).
 *
 * Queues:
 *  - maintenance: worker heartbeat (lets /health/ready report whether a worker is running)
 *  - catalogue:   nightly duplicate-product scan, also started on demand by staff (Phase 3)
 *  - deal-lifecycle: expire ended deals (every 5 min), mark unverified-for-too-long deals stale (hourly)
 *  - data-collection: queue scheduled runs of sources for the Python collectors (one scheduler per
 *    source), fail runs whose collector stopped reporting (every 5 min), reconcile schedulers (10 min)
 *  - price-tracking: record price alerts for shoppers' tracked products (every 15 min)
 * Later phases register their processors here.
 */
const log = createLogger('dealshub-worker');

async function main(): Promise<void> {
  if (!env.REDIS_URL) {
    throw new Error('REDIS_URL must be set to run the background worker');
  }

  await connectDatabase(env.MONGODB_URI, { appName: 'dealshub-worker' });

  const queueConnection = createRedisClient('worker-queue', { bullmq: true });
  const workerConnection = createRedisClient('worker-consumer', { bullmq: true });
  const stateClient = createRedisClient('worker-state', { bullmq: true });
  // Each Worker needs its own blocking connection.
  const catalogueConnection = createRedisClient('worker-catalogue', { bullmq: true });
  const dealConnection = createRedisClient('worker-deals', { bullmq: true });
  const collectionConnection = createRedisClient('worker-collection', { bullmq: true });
  const trackingConnection = createRedisClient('worker-price-tracking', { bullmq: true });

  const maintenanceQueue = createQueue(QueueNames.MAINTENANCE, queueConnection);
  // Idempotent: re-running the worker updates the existing scheduler instead of adding another.
  await maintenanceQueue.upsertJobScheduler(
    HEARTBEAT_JOB_NAME,
    { every: HEARTBEAT_INTERVAL_MS },
    { name: HEARTBEAT_JOB_NAME, opts: { attempts: 1, removeOnComplete: 100, removeOnFail: 100 } },
  );

  const catalogueQueue = createQueue(QueueNames.CATALOGUE, queueConnection);
  await catalogueQueue.upsertJobScheduler(DUPLICATE_SCAN_SCHEDULER_ID, DUPLICATE_SCAN_SCHEDULE, {
    name: DUPLICATE_SCAN_JOB_NAME,
    data: { requestedBy: null },
    opts: { attempts: 1 },
  });

  const dealQueue = createQueue(QueueNames.DEAL_LIFECYCLE, queueConnection);
  const lifecycleOptions = { attempts: 1, removeOnComplete: 200, removeOnFail: 200 };
  await dealQueue.upsertJobScheduler(EXPIRE_DEALS_JOB_NAME, { every: EXPIRE_DEALS_EVERY_MS }, { name: EXPIRE_DEALS_JOB_NAME, opts: lifecycleOptions });
  await dealQueue.upsertJobScheduler(MARK_STALE_DEALS_JOB_NAME, { every: MARK_STALE_DEALS_EVERY_MS }, { name: MARK_STALE_DEALS_JOB_NAME, opts: lifecycleOptions });

  const collectionQueue = createQueue(QueueNames.DATA_COLLECTION, queueConnection);
  await collectionQueue.upsertJobScheduler(SWEEP_COLLECTION_RUNS_JOB_NAME, { every: SWEEP_COLLECTION_RUNS_EVERY_MS }, { name: SWEEP_COLLECTION_RUNS_JOB_NAME, opts: lifecycleOptions });
  await collectionQueue.upsertJobScheduler(
    RECONCILE_SOURCE_SCHEDULES_JOB_NAME,
    { every: RECONCILE_SOURCE_SCHEDULES_EVERY_MS },
    { name: RECONCILE_SOURCE_SCHEDULES_JOB_NAME, opts: lifecycleOptions },
  );
  const trackingQueue = createQueue(QueueNames.PRICE_TRACKING, queueConnection);
  await trackingQueue.upsertJobScheduler(
    EVALUATE_PRICE_TRACKINGS_JOB_NAME,
    { every: EVALUATE_PRICE_TRACKINGS_EVERY_MS },
    { name: EVALUATE_PRICE_TRACKINGS_JOB_NAME, opts: lifecycleOptions },
  );

  // Apply source schedules now rather than in up to 10 minutes.
  await processReconcileSourceSchedules(collectionQueue);

  const maintenanceWorker = new Worker(
    QueueNames.MAINTENANCE,
    async (job: Job) => {
      switch (job.name) {
        case HEARTBEAT_JOB_NAME:
          return recordWorkerHeartbeat(stateClient);
        default:
          throw new Error(`Unknown maintenance job "${job.name}"`);
      }
    },
    { connection: workerConnection, prefix: QUEUE_PREFIX, concurrency: 1 },
  );

  const catalogueWorker = new Worker(
    QueueNames.CATALOGUE,
    async (job: Job) => {
      switch (job.name) {
        case DUPLICATE_SCAN_JOB_NAME:
          return processDuplicateScan();
        default:
          throw new Error(`Unknown catalogue job "${job.name}"`);
      }
    },
    // A scan reads the whole catalogue; one at a time is plenty.
    { connection: catalogueConnection, prefix: QUEUE_PREFIX, concurrency: 1 },
  );

  const dealWorker = new Worker(
    QueueNames.DEAL_LIFECYCLE,
    async (job: Job) => {
      switch (job.name) {
        case EXPIRE_DEALS_JOB_NAME:
          return processExpireDeals();
        case MARK_STALE_DEALS_JOB_NAME:
          return processMarkStaleDeals();
        default:
          throw new Error(`Unknown deal-lifecycle job "${job.name}"`);
      }
    },
    { connection: dealConnection, prefix: QUEUE_PREFIX, concurrency: 1 },
  );

  const collectionWorker = new Worker(
    QueueNames.DATA_COLLECTION,
    async (job: Job) => {
      switch (job.name) {
        case QUEUE_SOURCE_RUN_JOB_NAME:
          return processQueueSourceRun(job.data as { sourceId?: unknown });
        case SWEEP_COLLECTION_RUNS_JOB_NAME:
          return processSweepCollectionRuns();
        case RECONCILE_SOURCE_SCHEDULES_JOB_NAME:
          return processReconcileSourceSchedules(collectionQueue);
        default:
          throw new Error(`Unknown data-collection job "${job.name}"`);
      }
    },
    { connection: collectionConnection, prefix: QUEUE_PREFIX, concurrency: 1 },
  );

  const trackingWorker = new Worker(
    QueueNames.PRICE_TRACKING,
    async (job: Job) => {
      if (job.name === EVALUATE_PRICE_TRACKINGS_JOB_NAME) return processEvaluatePriceTrackings();
      throw new Error(`Unknown price-tracking job "${job.name}"`);
    },
    { connection: trackingConnection, prefix: QUEUE_PREFIX, concurrency: 1 },
  );

  for (const worker of [maintenanceWorker, catalogueWorker, dealWorker, collectionWorker, trackingWorker]) {
    worker.on('completed', (job) => log.debug({ jobId: job.id, job: job.name }, 'Job completed'));
    worker.on('failed', (job, err) => log.error({ jobId: job?.id, job: job?.name, err }, 'Job failed'));
    worker.on('error', (err) => log.error({ err }, 'Worker error'));
  }
  catalogueWorker.on('completed', (job, result) => log.info({ jobId: job.id, job: job.name, result }, 'Catalogue job finished'));

  await recordWorkerHeartbeat(stateClient);
  log.info(
    { queues: [QueueNames.MAINTENANCE, QueueNames.CATALOGUE, QueueNames.DEAL_LIFECYCLE, QueueNames.DATA_COLLECTION, QueueNames.PRICE_TRACKING] },
    'Background worker started',
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, 'Stopping background worker');
    await Promise.allSettled([maintenanceWorker.close(), catalogueWorker.close(), dealWorker.close(), collectionWorker.close(), trackingWorker.close()]);
    await Promise.allSettled([maintenanceQueue.close(), catalogueQueue.close(), dealQueue.close(), collectionQueue.close(), trackingQueue.close()]);
    await Promise.allSettled([
      queueConnection.quit(),
      workerConnection.quit(),
      catalogueConnection.quit(),
      dealConnection.quit(),
      collectionConnection.quit(),
      trackingConnection.quit(),
      stateClient.quit(),
      disconnectDatabase(),
    ]);
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  log.fatal({ err }, 'Background worker failed to start');
  process.exit(1);
});
