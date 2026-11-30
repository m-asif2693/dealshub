import type { Queue } from 'bullmq';
import { getRedis } from '../config/redis';
import { createLogger } from '../config/logger';
import type { SourceRecord } from '../modules/sources/source.model';
import { createQueue, QueueNames } from './queues';

/**
 * Schedules of collection runs: one BullMQ job scheduler per enabled source with a schedule
 * (`source-run:<id>`), whose job queues a run for the collectors. The API updates a source's
 * scheduler when the source changes; the worker reconciles all of them every 10 minutes, so a
 * change made while Redis was unreachable is applied later.
 */
export const QUEUE_SOURCE_RUN_JOB_NAME = 'queue-source-run';
const SCHEDULER_PREFIX = 'source-run:';

const log = createLogger('dealshub-api');
let queue: Queue | null = null;

export function sourceSchedulerId(sourceId: string): string {
  return `${SCHEDULER_PREFIX}${sourceId}`;
}

function collectionQueue(): Queue | null {
  const redis = getRedis();
  if (!redis || redis.status !== 'ready') return null;
  queue ??= createQueue(QueueNames.DATA_COLLECTION, redis);
  return queue;
}

/** Applies one source's schedule to its job scheduler (adds, updates or removes it). */
export async function applySourceSchedule(target: Queue, source: Pick<SourceRecord, '_id' | 'enabled' | 'schedule'>): Promise<void> {
  const id = sourceSchedulerId(source._id.toString());
  if (source.enabled && source.schedule) {
    await target.upsertJobScheduler(
      id,
      { pattern: source.schedule.cron, tz: source.schedule.timezone },
      { name: QUEUE_SOURCE_RUN_JOB_NAME, data: { sourceId: source._id.toString() }, opts: { attempts: 1, removeOnComplete: 100, removeOnFail: 100 } },
    );
  } else {
    await target.removeJobScheduler(id);
  }
}

/** Best effort from the API: the worker's reconciliation catches anything missed here. */
export async function syncSourceSchedule(source: Pick<SourceRecord, '_id' | 'enabled' | 'schedule'>): Promise<void> {
  const target = collectionQueue();
  if (!target) return;
  try {
    await applySourceSchedule(target, source);
  } catch (err) {
    log.warn({ err, sourceId: source._id.toString() }, 'Could not update the collection schedule; the worker will reconcile it');
  }
}

/** When the next scheduled run is due (null without a schedule, or when Redis is unavailable). */
export async function nextScheduledRun(sourceId: string): Promise<string | null> {
  const target = collectionQueue();
  if (!target) return null;
  try {
    const scheduler = await target.getJobScheduler(sourceSchedulerId(sourceId));
    return scheduler?.next ? new Date(scheduler.next).toISOString() : null;
  } catch {
    return null;
  }
}

/** Makes the schedulers match the sources: enabled sources with a schedule have one, nothing else does. */
export async function reconcileSourceSchedules(target: Queue, sources: Pick<SourceRecord, '_id' | 'enabled' | 'schedule'>[]): Promise<{ scheduled: number; removed: number }> {
  const wanted = new Map(sources.filter((source) => source.enabled && source.schedule).map((source) => [sourceSchedulerId(source._id.toString()), source]));
  for (const source of wanted.values()) await applySourceSchedule(target, source);
  let removed = 0;
  const existing = await target.getJobSchedulers(0, -1);
  for (const scheduler of existing) {
    const id = scheduler.id ?? scheduler.key;
    if (id.startsWith(SCHEDULER_PREFIX) && !wanted.has(id)) {
      await target.removeJobScheduler(id);
      removed += 1;
    }
  }
  return { scheduled: wanted.size, removed };
}

export async function closeCollectionQueue(): Promise<void> {
  const current = queue;
  queue = null;
  await current?.close();
}
