import { trusted, type Types } from 'mongoose';
import {
  ACTIVE_RUN_STATUSES,
  type IngestionBatchAttrs,
  IngestionBatchModel,
  type IngestionRejectionAttrs,
  IngestionRejectionModel,
  type IngestionRejectionRecord,
  type SyncRunAttrs,
  type SyncRunCounts,
  SyncRunModel,
  type SyncRunRecord,
  type SyncRunStatus,
} from './collection.models';

// sanitizeFilter: operator objects are marked with trusted() individually (see product.repository).

export interface SyncRunFilter {
  sourceId?: Types.ObjectId | undefined;
  status?: SyncRunStatus | undefined;
}

function runQuery(filter: SyncRunFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (filter.sourceId) query.sourceId = filter.sourceId;
  if (filter.status) query.status = filter.status;
  return query;
}

export class CollectionRepository {
  // ------------------------------------------------------------ runs

  async createRun(attrs: Omit<SyncRunAttrs, 'createdAt' | 'updatedAt'>): Promise<SyncRunRecord> {
    const created = await SyncRunModel.create(attrs);
    return created.toObject<SyncRunRecord>();
  }

  findRunById(id: Types.ObjectId | string): Promise<SyncRunRecord | null> {
    return SyncRunModel.findById(id).lean<SyncRunRecord>().exec();
  }

  findActiveRuns(sourceIds: readonly Types.ObjectId[]): Promise<SyncRunRecord[]> {
    if (sourceIds.length === 0) return Promise.resolve([]);
    return SyncRunModel.find({ sourceId: trusted({ $in: [...sourceIds] }), status: trusted({ $in: [...ACTIVE_RUN_STATUSES] }) })
      .lean<SyncRunRecord[]>()
      .exec();
  }

  /** Atomically gives the oldest queued run of a supported adapter to a collector. */
  claimNext(adapters: readonly string[], collectorId: string, now: Date): Promise<SyncRunRecord | null> {
    return SyncRunModel.findOneAndUpdate(
      { status: 'queued', adapterKey: trusted({ $in: [...adapters] }) },
      { $set: { status: 'running', startedAt: now, heartbeatAt: now, collectorId } },
      { sort: { queuedAt: 1, _id: 1 }, returnDocument: 'after' },
    )
      .lean<SyncRunRecord>()
      .exec();
  }

  heartbeat(id: Types.ObjectId, now: Date): Promise<SyncRunRecord | null> {
    return SyncRunModel.findOneAndUpdate({ _id: id, status: 'running' }, { $set: { heartbeatAt: now } }, { returnDocument: 'after' })
      .lean<SyncRunRecord>()
      .exec();
  }

  async incrementCounts(id: Types.ObjectId, counts: Partial<SyncRunCounts>, now: Date): Promise<void> {
    const inc: Record<string, number> = {};
    for (const [key, value] of Object.entries(counts)) if (value) inc[`counts.${key}`] = value;
    await SyncRunModel.updateOne({ _id: id }, { $set: { heartbeatAt: now }, ...(Object.keys(inc).length > 0 ? { $inc: inc } : {}) }).exec();
  }

  /** Ends a run if it is still in one of `from` (first ending wins). */
  finishRun(
    id: Types.ObjectId,
    from: readonly SyncRunStatus[],
    set: { status: SyncRunStatus; finishedAt: Date; errorMessage?: string | null; counts?: Partial<SyncRunCounts> },
  ): Promise<SyncRunRecord | null> {
    const update: Record<string, unknown> = { status: set.status, finishedAt: set.finishedAt, activeKey: null };
    if (set.errorMessage !== undefined) update.errorMessage = set.errorMessage;
    for (const [key, value] of Object.entries(set.counts ?? {})) update[`counts.${key}`] = value;
    return SyncRunModel.findOneAndUpdate({ _id: id, status: trusted({ $in: [...from] }) }, { $set: update }, { returnDocument: 'after' })
      .lean<SyncRunRecord>()
      .exec();
  }

  async cancelActive(sourceId: Types.ObjectId, reason: string, now: Date): Promise<number> {
    const result = await SyncRunModel.updateMany(
      { sourceId, status: trusted({ $in: [...ACTIVE_RUN_STATUSES] }) },
      { $set: { status: 'cancelled', activeKey: null, finishedAt: now, errorMessage: reason } },
    ).exec();
    return result.modifiedCount;
  }

  findStuckRunning(heartbeatBefore: Date): Promise<SyncRunRecord[]> {
    return SyncRunModel.find({ status: 'running', heartbeatAt: trusted({ $lt: heartbeatBefore }) }).lean<SyncRunRecord[]>().exec();
  }

  findStaleQueued(queuedBefore: Date): Promise<SyncRunRecord[]> {
    return SyncRunModel.find({ status: 'queued', queuedAt: trusted({ $lt: queuedBefore }) }).lean<SyncRunRecord[]>().exec();
  }

  listRuns(filter: SyncRunFilter, skip: number, limit: number): Promise<SyncRunRecord[]> {
    return SyncRunModel.find(runQuery(filter)).sort({ queuedAt: -1, _id: -1 }).skip(skip).limit(limit).lean<SyncRunRecord[]>().exec();
  }

  countRuns(filter: SyncRunFilter): Promise<number> {
    return SyncRunModel.countDocuments(runQuery(filter)).exec();
  }

  async countByStatus(): Promise<Record<SyncRunStatus, number>> {
    const rows = await SyncRunModel.aggregate<{ _id: SyncRunStatus; count: number }>([{ $group: { _id: '$status', count: { $sum: 1 } } }]).exec();
    const counts: Record<SyncRunStatus, number> = { queued: 0, running: 0, succeeded: 0, partially_succeeded: 0, failed: 0, cancelled: 0 };
    for (const row of rows) counts[row._id] = row.count;
    return counts;
  }

  // ------------------------------------------------------------ rejections

  async insertRejections(rows: Omit<IngestionRejectionAttrs, 'createdAt'>[], now: Date): Promise<void> {
    if (rows.length === 0) return;
    await IngestionRejectionModel.insertMany(rows.map((row) => ({ ...row, createdAt: now })), { ordered: false });
  }

  listRejections(filter: { sourceId?: Types.ObjectId | undefined; syncRunId?: Types.ObjectId | undefined }, skip: number, limit: number): Promise<IngestionRejectionRecord[]> {
    const query: Record<string, unknown> = {};
    if (filter.sourceId) query.sourceId = filter.sourceId;
    if (filter.syncRunId) query.syncRunId = filter.syncRunId;
    return IngestionRejectionModel.find(query).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean<IngestionRejectionRecord[]>().exec();
  }

  countRejections(filter: { sourceId?: Types.ObjectId | undefined; syncRunId?: Types.ObjectId | undefined }): Promise<number> {
    const query: Record<string, unknown> = {};
    if (filter.sourceId) query.sourceId = filter.sourceId;
    if (filter.syncRunId) query.syncRunId = filter.syncRunId;
    return IngestionRejectionModel.countDocuments(query).exec();
  }

  // ------------------------------------------------------------ processed batches

  async findBatch(key: string): Promise<IngestionBatchAttrs | null> {
    return IngestionBatchModel.findOne({ key }).lean<IngestionBatchAttrs>().exec();
  }

  /** Saves a batch answer; false when another request with the same key saved it first. */
  async saveBatch(attrs: Omit<IngestionBatchAttrs, 'createdAt'>, now: Date): Promise<boolean> {
    try {
      await IngestionBatchModel.create({ ...attrs, createdAt: now });
      return true;
    } catch (error) {
      if ((error as { code?: unknown }).code === 11000) return false;
      throw error;
    }
  }
}

export const collectionRepository = new CollectionRepository();
