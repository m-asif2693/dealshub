import type { Queue } from 'bullmq';
import { logger } from '../../config/logger';
import { collectionService } from '../../modules/collection/collection.service';
import { sourceRepository } from '../../modules/sources/source.repository';
import { reconcileSourceSchedules } from '../collection-jobs';

export { QUEUE_SOURCE_RUN_JOB_NAME } from '../collection-jobs';
export const SWEEP_COLLECTION_RUNS_JOB_NAME = 'sweep-collection-runs';
export const RECONCILE_SOURCE_SCHEDULES_JOB_NAME = 'reconcile-source-schedules';
export const SWEEP_COLLECTION_RUNS_EVERY_MS = 5 * 60_000;
export const RECONCILE_SOURCE_SCHEDULES_EVERY_MS = 10 * 60_000;

/** A source's schedule fired: queue a run for the collectors (skipped while one is queued or running). */
export async function processQueueSourceRun(data: { sourceId?: unknown }): Promise<{ result: string }> {
  if (typeof data.sourceId !== 'string') throw new Error('queue-source-run job without a sourceId');
  const result = await collectionService.queueScheduledRun(data.sourceId);
  if (result !== 'queued') logger.info({ sourceId: data.sourceId, result }, 'Scheduled collection skipped');
  return { result };
}

/** Runs whose collector stopped reporting fail; queued runs nobody picked up are cancelled. Idempotent. */
export async function processSweepCollectionRuns(): Promise<{ failed: number; cancelled: number }> {
  const result = await collectionService.sweep();
  if (result.failed > 0 || result.cancelled > 0) logger.warn(result, 'Collection runs ended by the sweep');
  return result;
}

/** Job schedulers follow the sources (enabled with a schedule). Idempotent. */
export async function processReconcileSourceSchedules(queue: Queue): Promise<{ scheduled: number; removed: number }> {
  return reconcileSourceSchedules(queue, await sourceRepository.findSchedules());
}
