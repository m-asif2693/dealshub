import { model, Schema, type Types } from 'mongoose';

/**
 * Collection runs (the spec's ScrapingLogs), records the API refused, and processed batches
 * (idempotency). One run = one collection of one source, by one collector.
 */

export const SYNC_RUN_TRIGGERS = ['schedule', 'manual'] as const;
export type SyncRunTrigger = (typeof SYNC_RUN_TRIGGERS)[number];

/**
 * queued -> running -> succeeded | partially_succeeded (some records refused) | failed
 * queued/running -> cancelled (source disabled or its permission revoked, or never picked up)
 */
export const SYNC_RUN_STATUSES = ['queued', 'running', 'succeeded', 'partially_succeeded', 'failed', 'cancelled'] as const;
export type SyncRunStatus = (typeof SYNC_RUN_STATUSES)[number];
export const ACTIVE_RUN_STATUSES: readonly SyncRunStatus[] = ['queued', 'running'];

/** What happened to each record submitted by a collector. */
export const RECORD_OUTCOMES = ['created', 'reverified', 'unchanged', 'held', 'rejected'] as const;
export type RecordOutcome = (typeof RECORD_OUTCOMES)[number];

export interface SyncRunCounts {
  /** Reported by the collector: records read from the source. */
  fetched: number;
  /** Records the collector refused before sending them. */
  rejectedByCollector: number;
  /** Records sent to the API. */
  submitted: number;
  created: number;
  reverified: number;
  unchanged: number;
  /** Waiting for a person to match them to a catalogue product. */
  held: number;
  rejected: number;
  /** Earlier offers replaced by a newer price from the same source. */
  superseded: number;
  /** Weekly flyers recorded for the first time (drafts unless the source may publish without review). */
  flyersCreated: number;
  /** Flyers seen again (updated when their details changed). */
  flyersReverified: number;
}

export function emptyCounts(): SyncRunCounts {
  return {
    fetched: 0,
    rejectedByCollector: 0,
    submitted: 0,
    created: 0,
    reverified: 0,
    unchanged: 0,
    held: 0,
    rejected: 0,
    superseded: 0,
    flyersCreated: 0,
    flyersReverified: 0,
  };
}

export interface SyncRunAttrs {
  sourceId: Types.ObjectId;
  retailerId: Types.ObjectId;
  countryCode: string;
  adapterKey: string;
  trigger: SyncRunTrigger;
  status: SyncRunStatus;
  /** The source id while queued or running (unique): one active run per source. */
  activeKey: string | null;
  requestedBy: Types.ObjectId | null;
  queuedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  heartbeatAt: Date | null;
  collectorId: string | null;
  counts: SyncRunCounts;
  errorMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SyncRunRecord = SyncRunAttrs & { _id: Types.ObjectId };

const countsSchema = new Schema<SyncRunCounts>(
  {
    fetched: { type: Number, default: 0, min: 0 },
    rejectedByCollector: { type: Number, default: 0, min: 0 },
    submitted: { type: Number, default: 0, min: 0 },
    created: { type: Number, default: 0, min: 0 },
    reverified: { type: Number, default: 0, min: 0 },
    unchanged: { type: Number, default: 0, min: 0 },
    held: { type: Number, default: 0, min: 0 },
    rejected: { type: Number, default: 0, min: 0 },
    superseded: { type: Number, default: 0, min: 0 },
    flyersCreated: { type: Number, default: 0, min: 0 },
    flyersReverified: { type: Number, default: 0, min: 0 },
  },
  { _id: false },
);

const syncRunSchema = new Schema<SyncRunAttrs>(
  {
    sourceId: { type: Schema.Types.ObjectId, ref: 'Source', required: true },
    retailerId: { type: Schema.Types.ObjectId, ref: 'Retailer', required: true },
    countryCode: { type: String, required: true },
    adapterKey: { type: String, required: true },
    trigger: { type: String, required: true, enum: SYNC_RUN_TRIGGERS },
    status: { type: String, required: true, enum: SYNC_RUN_STATUSES, default: 'queued' },
    activeKey: { type: String, default: null },
    requestedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    queuedAt: { type: Date, required: true },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
    heartbeatAt: { type: Date, default: null },
    collectorId: { type: String, default: null, maxlength: 120 },
    counts: { type: countsSchema, required: true, default: emptyCounts },
    errorMessage: { type: String, default: null, maxlength: 1000 },
  },
  { timestamps: true, collection: 'syncRuns' },
);

syncRunSchema.index({ sourceId: 1, queuedAt: -1 });
syncRunSchema.index({ status: 1, queuedAt: 1 });
syncRunSchema.index({ activeKey: 1 }, { unique: true, partialFilterExpression: { activeKey: { $type: 'string' } }, name: 'activeKey_unique' });

export const SyncRunModel = model<SyncRunAttrs>('SyncRun', syncRunSchema);

// ---------------------------------------------------------------- rejections

export const REJECTION_STAGES = ['collector', 'api'] as const;
export type RejectionStage = (typeof REJECTION_STAGES)[number];

/** Kept 90 days for debugging and for admins to see what a source sent that could not be used. */
export const REJECTION_RETENTION_SECONDS = 90 * 24 * 3600;

export interface IngestionRejectionAttrs {
  sourceId: Types.ObjectId;
  syncRunId: Types.ObjectId;
  externalId: string | null;
  stage: RejectionStage;
  reasons: { path: string | null; message: string }[];
  /** The record as received (truncated). */
  record: unknown;
  createdAt: Date;
}

export type IngestionRejectionRecord = IngestionRejectionAttrs & { _id: Types.ObjectId };

const rejectionSchema = new Schema<IngestionRejectionAttrs>(
  {
    sourceId: { type: Schema.Types.ObjectId, ref: 'Source', required: true },
    syncRunId: { type: Schema.Types.ObjectId, ref: 'SyncRun', required: true },
    externalId: { type: String, default: null, maxlength: 200 },
    stage: { type: String, required: true, enum: REJECTION_STAGES },
    reasons: {
      type: [new Schema({ path: { type: String, default: null }, message: { type: String, required: true, maxlength: 500 } }, { _id: false })],
      default: [],
    },
    record: { type: Schema.Types.Mixed, default: null },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { collection: 'ingestionRejections' },
);

rejectionSchema.index({ syncRunId: 1, createdAt: 1 });
rejectionSchema.index({ sourceId: 1, createdAt: -1 });
rejectionSchema.index({ createdAt: 1 }, { expireAfterSeconds: REJECTION_RETENTION_SECONDS, name: 'createdAt_ttl' });

export const IngestionRejectionModel = model<IngestionRejectionAttrs>('IngestionRejection', rejectionSchema);

// ---------------------------------------------------------------- processed batches

/** A batch resent with the same Idempotency-Key gets the first answer again (kept 7 days). */
export interface IngestionBatchAttrs {
  key: string;
  syncRunId: Types.ObjectId;
  response: unknown;
  createdAt: Date;
}

const batchSchema = new Schema<IngestionBatchAttrs>(
  {
    key: { type: String, required: true, maxlength: 300 },
    syncRunId: { type: Schema.Types.ObjectId, ref: 'SyncRun', required: true },
    response: { type: Schema.Types.Mixed, default: null },
    createdAt: { type: Date, required: true, default: () => new Date() },
  },
  { collection: 'ingestionBatches' },
);

batchSchema.index({ key: 1 }, { unique: true });
batchSchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600, name: 'createdAt_ttl' });

export const IngestionBatchModel = model<IngestionBatchAttrs>('IngestionBatch', batchSchema);
