import type { Queue } from 'bullmq';
import { getRedis } from '../config/redis';
import type { DuplicateScanReport } from '../modules/match-reviews/match-review.service';
import { DUPLICATE_SCAN_JOB_NAME, DUPLICATE_SCAN_SCHEDULER_ID } from './processors/duplicate-scan.processor';
import { createQueue, QueueNames } from './queues';

/**
 * API-side access to the catalogue queue: staff can start a duplicate scan on demand and see how
 * the last one went. The work itself runs in the background worker (src/jobs/worker.ts).
 */

export interface DuplicateScanStatus {
  /** False when Redis is not configured or not reachable: background jobs cannot run. */
  available: boolean;
  state: 'idle' | 'queued' | 'running' | 'unknown';
  lastRun: (DuplicateScanReport & { requestedBy: string | null }) | null;
  lastFailure: { failedAt: string; message: string } | null;
  /** Next nightly run, when the worker has registered its schedule. */
  nextScheduledAt: string | null;
}

let queue: Queue | null = null;

function catalogueQueue(): Queue | null {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return null;
  queue ??= createQueue(QueueNames.CATALOGUE, redis);
  return queue;
}

/** Queues a duplicate scan unless one is already waiting or running. */
export async function requestDuplicateScan(requestedBy: string | null): Promise<{ queued: boolean; alreadyQueued: boolean }> {
  const target = catalogueQueue();
  if (!target) return { queued: false, alreadyQueued: false };
  const pending = await target.getJobCounts('waiting', 'active', 'prioritized');
  const alreadyQueued = Object.values(pending).some((count) => count > 0);
  if (!alreadyQueued) {
    await target.add(DUPLICATE_SCAN_JOB_NAME, { requestedBy }, { attempts: 1, deduplication: { id: DUPLICATE_SCAN_JOB_NAME } });
  }
  return { queued: true, alreadyQueued };
}

export async function getDuplicateScanStatus(): Promise<DuplicateScanStatus> {
  const target = catalogueQueue();
  if (!target) return { available: false, state: 'unknown', lastRun: null, lastFailure: null, nextScheduledAt: null };
  const [counts, completed, failed, scheduler] = await Promise.all([
    target.getJobCounts('waiting', 'active', 'prioritized'),
    target.getJobs(['completed'], 0, 0, false),
    target.getJobs(['failed'], 0, 0, false),
    target.getJobScheduler(DUPLICATE_SCAN_SCHEDULER_ID),
  ]);
  const last = completed[0];
  const lastFailed = failed[0];
  const state = (counts.active ?? 0) > 0 ? 'running' : (counts.waiting ?? 0) + (counts.prioritized ?? 0) > 0 ? 'queued' : 'idle';
  return {
    available: true,
    state,
    lastRun: last?.returnvalue ? { ...(last.returnvalue as DuplicateScanReport), requestedBy: (last.data as { requestedBy?: string | null }).requestedBy ?? null } : null,
    lastFailure:
      lastFailed && (!last?.finishedOn || (lastFailed.finishedOn ?? 0) > last.finishedOn)
        ? { failedAt: new Date(lastFailed.finishedOn ?? lastFailed.timestamp).toISOString(), message: lastFailed.failedReason ?? 'Unknown error' }
        : null,
    nextScheduledAt: scheduler?.next ? new Date(scheduler.next).toISOString() : null,
  };
}

export async function closeCatalogueQueue(): Promise<void> {
  const current = queue;
  queue = null;
  await current?.close();
}
