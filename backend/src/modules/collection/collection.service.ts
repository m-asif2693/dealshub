import { Types } from 'mongoose';
import { env } from '../../config/env';
import { AppError } from '../../utils/app-error';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import type { CountryRecord } from '../countries/country.model';
import { type CountryRepository, countryRepository } from '../countries/country.repository';
import type { RetailerRecord } from '../retailers/retailer.model';
import { type RetailerRepository, retailerRepository } from '../retailers/retailer.repository';
import { enableProblems } from '../sources/source-rules';
import type { SourceRecord } from '../sources/source.model';
import { type SourceRepository, sourceRepository } from '../sources/source.repository';
import {
  ACTIVE_RUN_STATUSES,
  emptyCounts,
  type IngestionRejectionRecord,
  type SyncRunCounts,
  type SyncRunRecord,
  type SyncRunStatus,
  type SyncRunTrigger,
} from './collection.models';
import { type CollectionRepository, collectionRepository } from './collection.repository';
import { type IngestionService, ingestionService, type RecordResult } from './ingestion.service';

/** A queued run nobody picked up within this time is cancelled (no collector is running). */
const QUEUED_RUN_TIMEOUT_MS = 24 * 3_600_000;

export interface SyncRunDto {
  id: string;
  source: { id: string; name: string } | null;
  retailer: { id: string; name: string } | null;
  adapterKey: string;
  trigger: SyncRunTrigger;
  status: SyncRunStatus;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  heartbeatAt: string | null;
  collectorId: string | null;
  counts: SyncRunCounts;
  errorMessage: string | null;
}

export interface RejectionDto {
  id: string;
  syncRunId: string;
  externalId: string | null;
  stage: 'collector' | 'api';
  reasons: { path: string | null; message: string }[];
  record: unknown;
  createdAt: string;
}

/** What a collector needs to run a claimed source. */
export interface ClaimedRunDto {
  run: { id: string; trigger: SyncRunTrigger };
  source: {
    id: string;
    name: string;
    adapterKey: string;
    collectionMethod: string;
    endpointUrl: string | null;
    requestsPerMinute: number;
    /** Website collection obeys robots.txt; feeds and APIs follow their agreement instead. */
    obeyRobotsTxt: boolean;
  };
  retailer: { id: string; name: string; countryCode: string; currencyCode: string; timezone: string };
}

export interface CompleteInput {
  outcome: 'succeeded' | 'failed';
  fetched: number;
  rejected: { externalId?: string | null | undefined; reasons: { path?: string | null | undefined; message: string }[]; record?: unknown }[];
  errorMessage?: string | null | undefined;
}

function toRunDto(run: SyncRunRecord, sources: Map<string, SourceRecord>, retailers: Map<string, RetailerRecord>): SyncRunDto {
  const source = sources.get(run.sourceId.toString());
  const retailer = retailers.get(run.retailerId.toString());
  return {
    id: run._id.toString(),
    source: source ? { id: source._id.toString(), name: source.name } : null,
    retailer: retailer ? { id: retailer._id.toString(), name: retailer.name } : null,
    adapterKey: run.adapterKey,
    trigger: run.trigger,
    status: run.status,
    queuedAt: run.queuedAt.toISOString(),
    startedAt: run.startedAt?.toISOString() ?? null,
    finishedAt: run.finishedAt?.toISOString() ?? null,
    heartbeatAt: run.heartbeatAt?.toISOString() ?? null,
    collectorId: run.collectorId,
    counts: { ...emptyCounts(), ...run.counts },
    errorMessage: run.errorMessage,
  };
}

function runNotActive(message: string): AppError {
  return new AppError(409, 'CONFLICT', message, { context: { reason: 'run_not_active' } });
}

/**
 * Collection runs: queued by schedules or staff, claimed by collectors, fed record batches, and
 * completed. Every step re-checks that the source is still enabled and permitted, so disabling a
 * source or revoking its permission stops a running collection at its next batch.
 */
export class CollectionService {
  constructor(
    private readonly runs: CollectionRepository = collectionRepository,
    private readonly sources: SourceRepository = sourceRepository,
    private readonly retailers: RetailerRepository = retailerRepository,
    private readonly countries: CountryRepository = countryRepository,
    private readonly ingestion: IngestionService = ingestionService,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  // ================================================================ queueing

  /** Queues a run of an enabled source; one queued or running run per source. */
  async queueRun(source: SourceRecord, trigger: SyncRunTrigger, requestedBy: Types.ObjectId | null): Promise<SyncRunRecord> {
    const retailer = await this.retailers.findById(source.retailerId);
    const problems = enableProblems({ ...source, retailerArchived: !retailer || !!retailer.archivedAt });
    if (!source.enabled || problems.length > 0 || !source.adapterKey) {
      throw AppError.conflict(`This source cannot be collected: ${problems[0] ?? 'it is disabled'}.`);
    }
    try {
      return await this.runs.createRun({
        sourceId: source._id,
        retailerId: source.retailerId,
        countryCode: source.countryCode,
        adapterKey: source.adapterKey,
        trigger,
        status: 'queued',
        activeKey: source._id.toString(),
        requestedBy,
        queuedAt: this.clock(),
        startedAt: null,
        finishedAt: null,
        heartbeatAt: null,
        collectorId: null,
        counts: emptyCounts(),
        errorMessage: null,
      });
    } catch (error) {
      if ((error as { code?: unknown }).code === 11000) throw AppError.conflict('A collection of this source is already queued or running.');
      throw error;
    }
  }

  /** Scheduled runs skip sources that are busy or no longer runnable instead of failing. */
  async queueScheduledRun(sourceId: string): Promise<'queued' | 'busy' | 'not_runnable'> {
    const source = await this.sources.findById(sourceId);
    if (!source || !source.enabled) return 'not_runnable';
    try {
      await this.queueRun(source, 'schedule', null);
      return 'queued';
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 409) return error.message.includes('already queued') ? 'busy' : 'not_runnable';
      throw error;
    }
  }

  async cancelActiveRuns(sourceId: Types.ObjectId, reason: string): Promise<number> {
    return this.runs.cancelActive(sourceId, reason, this.clock());
  }

  async activeRuns(sourceIds: readonly Types.ObjectId[]): Promise<Map<string, SyncRunRecord>> {
    const runs = await this.runs.findActiveRuns(sourceIds);
    return new Map(runs.map((run) => [run.sourceId.toString(), run]));
  }

  async countRuns(sourceId: Types.ObjectId): Promise<number> {
    return this.runs.countRuns({ sourceId });
  }

  // ================================================================ collector protocol

  /** Gives the oldest queued run of a supported adapter to a collector (null when there is none). */
  async claim(collectorId: string, adapters: string[]): Promise<ClaimedRunDto | null> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const now = this.clock();
      const run = await this.runs.claimNext(adapters, collectorId, now);
      if (!run) return null;
      const context = await this.runnable(run);
      if ('problem' in context) {
        await this.runs.finishRun(run._id, ['running'], { status: 'cancelled', finishedAt: now, errorMessage: context.problem });
        continue;
      }
      await this.sources.updateById(context.source._id, { lastRunAt: now });
      return {
        run: { id: run._id.toString(), trigger: run.trigger },
        source: {
          id: context.source._id.toString(),
          name: context.source.name,
          adapterKey: run.adapterKey,
          collectionMethod: context.source.collectionMethod,
          endpointUrl: context.source.endpointUrl,
          requestsPerMinute: context.source.requestsPerMinute,
          obeyRobotsTxt: context.source.collectionMethod === 'permitted_scraping',
        },
        retailer: {
          id: context.retailer._id.toString(),
          name: context.retailer.name,
          countryCode: context.retailer.countryCode,
          currencyCode: context.retailer.currencyCode,
          timezone: context.country?.defaultTimezone ?? 'UTC',
        },
      };
    }
    return null;
  }

  async heartbeat(runId: string): Promise<{ status: SyncRunStatus }> {
    const run = await this.activeRun(runId);
    await this.runs.heartbeat(run._id, this.clock());
    return { status: 'running' };
  }

  /** One batch of records (at most 200). Resending a batch with the same key returns the first answer. */
  async ingest(runId: string, idempotencyKey: string, records: unknown[]): Promise<{ results: RecordResult[]; counts: Partial<SyncRunCounts>; replayed: boolean }> {
    const run = await this.activeRun(runId);
    const key = `${run._id.toString()}:${idempotencyKey}`;
    const previous = await this.runs.findBatch(key);
    if (previous) return { ...(previous.response as { results: RecordResult[]; counts: Partial<SyncRunCounts> }), replayed: true };

    const context = await this.runnable(run);
    if ('problem' in context) {
      await this.runs.finishRun(run._id, ['running'], { status: 'cancelled', finishedAt: this.clock(), errorMessage: context.problem });
      throw runNotActive(`The collection was stopped: ${context.problem}.`);
    }
    const batch = await this.ingestion.processBatch(context.source, context.retailer, run._id, records);
    const now = this.clock();
    await this.runs.insertRejections(batch.rejections, now);
    const response = { results: batch.results, counts: batch.counts };
    if (await this.runs.saveBatch({ key, syncRunId: run._id, response }, now)) {
      await this.runs.incrementCounts(run._id, batch.counts, now);
    }
    return { ...response, replayed: false };
  }

  /** The collector finished: the run gets its final status and the source its health. */
  async complete(runId: string, input: CompleteInput): Promise<SyncRunDto> {
    const run = await this.activeRun(runId);
    const now = this.clock();
    await this.runs.insertRejections(
      input.rejected.slice(0, 500).map((rejection) => ({
        sourceId: run.sourceId,
        syncRunId: run._id,
        externalId: rejection.externalId ?? null,
        stage: 'collector' as const,
        reasons: rejection.reasons.map((reason) => ({ path: reason.path ?? null, message: reason.message })),
        record: rejection.record ?? null,
      })),
      now,
    );
    const refused = (run.counts.rejected ?? 0) + input.rejected.length;
    const status: SyncRunStatus = input.outcome === 'failed' ? 'failed' : refused > 0 ? 'partially_succeeded' : 'succeeded';
    const finished = await this.runs.finishRun(run._id, ['running'], {
      status,
      finishedAt: now,
      errorMessage: input.outcome === 'failed' ? (input.errorMessage ?? 'The collector reported a failure') : null,
      counts: { fetched: input.fetched, rejectedByCollector: input.rejected.length },
    });
    if (!finished) throw runNotActive('This collection is no longer running.');
    await this.recordSourceHealth(finished, status === 'failed' ? finished.errorMessage : null);
    const [dto] = await this.toDtos([finished]);
    return dto!;
  }

  /** Runs whose collector stopped reporting fail; queued runs nobody picked up are cancelled. */
  async sweep(): Promise<{ failed: number; cancelled: number }> {
    const now = this.clock();
    let failed = 0;
    for (const run of await this.runs.findStuckRunning(new Date(now.getTime() - env.COLLECTOR_RUN_TIMEOUT_MINUTES * 60_000))) {
      const message = `The collector stopped responding (no report for ${env.COLLECTOR_RUN_TIMEOUT_MINUTES} minutes)`;
      const finished = await this.runs.finishRun(run._id, ['running'], { status: 'failed', finishedAt: now, errorMessage: message });
      if (finished) {
        failed += 1;
        await this.recordSourceHealth(finished, message);
      }
    }
    let cancelled = 0;
    for (const run of await this.runs.findStaleQueued(new Date(now.getTime() - QUEUED_RUN_TIMEOUT_MS))) {
      const finished = await this.runs.finishRun(run._id, ['queued'], { status: 'cancelled', finishedAt: now, errorMessage: 'No collector picked up this run within 24 hours' });
      if (finished) cancelled += 1;
    }
    return { failed, cancelled };
  }

  // ================================================================ admin reads

  async listRuns(query: { sourceId?: string | undefined; status?: SyncRunStatus | undefined; page: number; pageSize: number }): Promise<{ items: SyncRunDto[]; meta: PaginationMeta; counts: Record<SyncRunStatus, number> }> {
    const filter = { sourceId: query.sourceId ? new Types.ObjectId(query.sourceId) : undefined, status: query.status };
    const { skip, limit } = toSkipLimit(query);
    const [records, total, counts] = await Promise.all([this.runs.listRuns(filter, skip, limit), this.runs.countRuns(filter), this.runs.countByStatus()]);
    return { items: await this.toDtos(records), meta: buildPaginationMeta(query.page, query.pageSize, total), counts };
  }

  async getRun(id: string): Promise<SyncRunDto> {
    const run = await this.runs.findRunById(id);
    if (!run) throw AppError.notFound('Collection run not found');
    const [dto] = await this.toDtos([run]);
    return dto!;
  }

  async listRejections(query: { sourceId?: string | undefined; syncRunId?: string | undefined; page: number; pageSize: number }): Promise<{ items: RejectionDto[]; meta: PaginationMeta }> {
    const filter = {
      sourceId: query.sourceId ? new Types.ObjectId(query.sourceId) : undefined,
      syncRunId: query.syncRunId ? new Types.ObjectId(query.syncRunId) : undefined,
    };
    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([this.runs.listRejections(filter, skip, limit), this.runs.countRejections(filter)]);
    return { items: records.map(toRejectionDto), meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  // ================================================================ helpers

  private async activeRun(runId: string): Promise<SyncRunRecord> {
    const run = await this.runs.findRunById(runId);
    if (!run) throw AppError.notFound('Collection run not found');
    if (run.status !== 'running') throw runNotActive(`This collection is ${run.status === 'queued' ? 'not started' : 'no longer running'} (${run.status}).`);
    return run;
  }

  /** The source of a run must still be enabled and permitted, and its retailer present. */
  private async runnable(run: SyncRunRecord): Promise<{ source: SourceRecord; retailer: RetailerRecord; country: CountryRecord | null } | { problem: string }> {
    const source = await this.sources.findById(run.sourceId);
    if (!source) return { problem: 'the source was deleted' };
    const retailer = await this.retailers.findById(source.retailerId);
    if (!retailer) return { problem: 'the retailer was deleted' };
    if (!source.enabled) return { problem: 'the source was disabled' };
    const problems = enableProblems({ ...source, retailerArchived: !!retailer.archivedAt });
    if (problems.length > 0) return { problem: problems[0]!.toLowerCase() };
    if (source.adapterKey !== run.adapterKey) return { problem: 'the source now uses another collector' };
    const country = await this.countries.findById(retailer.countryId);
    return { source, retailer, country };
  }

  private async recordSourceHealth(run: SyncRunRecord, error: string | null): Promise<void> {
    const now = this.clock();
    if (error) {
      await this.sources.updateById(run.sourceId, { lastFailureAt: now, lastError: error.slice(0, 1000) }, { consecutiveFailures: 1 });
    } else {
      await this.sources.updateById(run.sourceId, { lastSuccessAt: now, lastError: null, consecutiveFailures: 0 });
    }
  }

  private async toDtos(runs: SyncRunRecord[]): Promise<SyncRunDto[]> {
    const sourceIds = [...new Map(runs.map((run) => [run.sourceId.toString(), run.sourceId])).values()];
    const retailerIds = [...new Map(runs.map((run) => [run.retailerId.toString(), run.retailerId])).values()];
    const [sources, retailers] = await Promise.all([this.sources.findByIds(sourceIds), this.retailers.findByIds(retailerIds)]);
    const sourcesById = new Map(sources.map((source) => [source._id.toString(), source]));
    const retailersById = new Map(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    return runs.map((run) => toRunDto(run, sourcesById, retailersById));
  }
}

function toRejectionDto(record: IngestionRejectionRecord): RejectionDto {
  return {
    id: record._id.toString(),
    syncRunId: record.syncRunId.toString(),
    externalId: record.externalId,
    stage: record.stage,
    reasons: record.reasons.map((reason) => ({ path: reason.path ?? null, message: reason.message })),
    record: record.record,
    createdAt: record.createdAt.toISOString(),
  };
}

export const ACTIVE_STATUSES = ACTIVE_RUN_STATUSES;
export const collectionService = new CollectionService();
