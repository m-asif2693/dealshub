import { Types } from 'mongoose';
import { env } from '../../config/env';
import { syncSourceSchedule } from '../../jobs/collection-jobs';
import { AppError } from '../../utils/app-error';
import { buildPaginationMeta, type PaginationMeta, toSkipLimit } from '../../utils/pagination';
import { slugify } from '../../utils/slug';
import type { ActorContext } from '../audit/actor';
import { type AuditService, auditService } from '../audit/audit.service';
import { type CollectionService, collectionService, type SyncRunDto } from '../collection/collection.service';
import { type ListingReviewRepository, listingReviewRepository } from '../listing-reviews/listing-review.repository';
import type { RetailerRecord } from '../retailers/retailer.model';
import { type RetailerRepository, retailerRepository } from '../retailers/retailer.repository';
import { type UserRepository, userRepository } from '../users/user.repository';
import { type CollectionMethod, enableProblems, isAdapterKey, type PermissionStatus, TRUSTED_FEED_METHODS } from './source-rules';
import { type ActiveRunSummary, type AdminSourceDto, sourceAuditSnapshot, toAdminSourceDto } from './source.dto';
import { pendingPermission, type SourceAttrs, type SourceRecord } from './source.model';
import { type SourceRepository, sourceRepository } from './source.repository';

export interface SourceInput {
  name: string;
  retailerId: string;
  collectionMethod: CollectionMethod;
  adapterKey?: string | null | undefined;
  endpointUrl?: string | null | undefined;
  requestsPerMinute?: number | undefined;
  schedule?: { cron: string; timezone: string } | null | undefined;
  staleAfterHours?: number | undefined;
  publishWithoutReview?: boolean | undefined;
  notes?: string | null | undefined;
}

export type SourcePatch = Partial<Omit<SourceInput, 'retailerId'>>;

export interface PermissionDecision {
  status: 'approved' | 'denied' | 'revoked';
  automatedCollectionAllowed: boolean;
  redistributionAllowed: boolean;
  historicalAccessAllowed?: boolean | undefined;
  termsUrl?: string | null | undefined;
  termsReviewedAt?: string | null | undefined;
  robotsTxtReviewedAt?: string | null | undefined;
  accessRestrictions: boolean;
  evidence?: string | null | undefined;
  notes?: string | null | undefined;
}

export interface SourceListQuery {
  q?: string | undefined;
  retailerId?: string | undefined;
  enabled?: boolean | undefined;
  permissionStatus?: PermissionStatus | undefined;
  page: number;
  pageSize: number;
}

/** Changing how the data is obtained needs a new permission review. */
const PERMISSION_SCOPE_FIELDS = ['collectionMethod', 'endpointUrl'] as const;

function day(value: string | null | undefined): Date | null {
  return value ? new Date(`${value}T00:00:00.000Z`) : null;
}

function assertEndpointAllowed(url: string | null | undefined): void {
  if (url && env.NODE_ENV === 'production' && !url.startsWith('https://')) {
    throw AppError.invalidField('body.endpointUrl', 'Use an https:// address');
  }
}

/**
 * Data sources and their permission records (spec 7–8, 21.8). Admins record sources and their
 * settings; only super admins decide permission; a source runs only while that permission allows
 * automated collection and publication. Every change is audited.
 */
export class SourceService {
  constructor(
    private readonly sources: SourceRepository = sourceRepository,
    private readonly retailers: RetailerRepository = retailerRepository,
    private readonly users: UserRepository = userRepository,
    private readonly collection: CollectionService = collectionService,
    private readonly listings: ListingReviewRepository = listingReviewRepository,
    private readonly audit: AuditService = auditService,
    private readonly clock: () => Date = () => new Date(),
    private readonly scheduleSync: (source: SourceRecord) => Promise<void> = syncSourceSchedule,
  ) {}

  async list(query: SourceListQuery): Promise<{ items: AdminSourceDto[]; meta: PaginationMeta }> {
    const filter = {
      q: query.q?.trim() || undefined,
      retailerId: query.retailerId ? new Types.ObjectId(query.retailerId) : undefined,
      enabled: query.enabled,
      permissionStatus: query.permissionStatus,
    };
    const { skip, limit } = toSkipLimit(query);
    const [records, total] = await Promise.all([this.sources.listAdmin(filter, skip, limit), this.sources.countAdmin(filter)]);
    return { items: await this.toDtos(records), meta: buildPaginationMeta(query.page, query.pageSize, total) };
  }

  async get(id: string): Promise<AdminSourceDto> {
    const [dto] = await this.toDtos([await this.findOrThrow(id)]);
    return dto!;
  }

  async listForRetailer(retailerId: string): Promise<AdminSourceDto[]> {
    return this.toDtos(await this.sources.findByRetailer(new Types.ObjectId(retailerId)));
  }

  async summary(): Promise<{ total: number; enabled: number; approved: number; failing: number; awaitingDecision: number }> {
    return this.sources.summary();
  }

  async create(input: SourceInput, actor: ActorContext, canApprove: boolean): Promise<AdminSourceDto> {
    const retailer = await this.retailers.findById(input.retailerId);
    if (!retailer) throw AppError.invalidField('body.retailerId', 'Choose a retailer');
    if (retailer.archivedAt) throw AppError.invalidField('body.retailerId', 'This retailer is archived');
    this.assertSettings(input.collectionMethod, input.adapterKey ?? null, input.endpointUrl ?? null);
    if (input.publishWithoutReview) this.assertPublishWithoutReview(input.collectionMethod, canApprove);

    const userId = actor.userId ? new Types.ObjectId(actor.userId) : null;
    const created = await this.sources.create({
      name: input.name,
      slug: await this.uniqueSlug(`${retailer.slug}-${slugify(input.name)}`),
      retailerId: retailer._id,
      countryId: retailer.countryId,
      countryCode: retailer.countryCode,
      collectionMethod: input.collectionMethod,
      adapterKey: input.adapterKey ?? null,
      endpointUrl: input.endpointUrl ?? null,
      requestsPerMinute: input.requestsPerMinute ?? 6,
      schedule: input.schedule ?? null,
      staleAfterHours: input.staleAfterHours ?? 48,
      publishWithoutReview: input.publishWithoutReview ?? false,
      notes: input.notes ?? null,
      permission: pendingPermission(),
      enabled: false,
      lastRunAt: null,
      lastSuccessAt: null,
      lastFailureAt: null,
      lastError: null,
      consecutiveFailures: 0,
      createdBy: userId,
      updatedBy: userId,
    });
    await this.audit.record(actor, { action: 'source.created', entityType: 'source', entityId: created._id, next: sourceAuditSnapshot(created) });
    return this.get(created._id.toString());
  }

  /** Edits settings. A new collection method or address returns the permission to review and disables the source. */
  async update(id: string, patch: SourcePatch, actor: ActorContext, canApprove: boolean): Promise<AdminSourceDto> {
    const existing = await this.findOrThrow(id);
    const next = { ...existing, ...Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) } as SourceRecord;
    this.assertSettings(next.collectionMethod, next.adapterKey, next.endpointUrl);
    if (patch.publishWithoutReview !== undefined && patch.publishWithoutReview !== existing.publishWithoutReview) {
      if (patch.publishWithoutReview) this.assertPublishWithoutReview(next.collectionMethod, canApprove);
      else if (!canApprove) throw AppError.forbidden('Only a super admin changes whether a source publishes without review.');
    }

    const set: Partial<SourceAttrs> = { updatedBy: actor.userId ? new Types.ObjectId(actor.userId) : null };
    for (const [key, value] of Object.entries(patch)) if (value !== undefined) (set as Record<string, unknown>)[key] = value;
    const scopeChanged = PERMISSION_SCOPE_FIELDS.some((field) => patch[field] !== undefined && patch[field] !== existing[field]);
    if (scopeChanged && existing.permission.status !== 'pending') {
      set.permission = { ...pendingPermission(), notes: 'The collection method or address changed: review the permission again' };
      set.enabled = false;
      set.publishWithoutReview = false;
    }
    if (next.publishWithoutReview && !TRUSTED_FEED_METHODS.includes(next.collectionMethod)) set.publishWithoutReview = false;

    const updated = await this.sources.updateById(existing._id, set);
    if (!updated) throw AppError.notFound('Source not found');
    if (existing.enabled && !updated.enabled) await this.collection.cancelActiveRuns(updated._id, 'The source settings changed and its permission must be reviewed again');
    await this.scheduleSync(updated);
    await this.audit.record(actor, {
      action: 'source.updated',
      entityType: 'source',
      entityId: existing._id,
      previous: sourceAuditSnapshot(existing),
      next: sourceAuditSnapshot(updated),
    });
    return this.get(id);
  }

  /** A super admin's decision on the permission record (spec 7.2). */
  async decidePermission(id: string, decision: PermissionDecision, actor: ActorContext): Promise<AdminSourceDto> {
    const existing = await this.findOrThrow(id);
    const now = this.clock();
    if (decision.status === 'approved') {
      if (!decision.evidence || decision.evidence.trim().length < 10) {
        throw AppError.invalidField('body.evidence', 'Describe how permission was given (agreement, email, API terms...)');
      }
      const reviewed = day(decision.termsReviewedAt);
      if (!reviewed) throw AppError.invalidField('body.termsReviewedAt', 'Enter the date the terms were reviewed');
      if (reviewed.getTime() > now.getTime()) throw AppError.invalidField('body.termsReviewedAt', 'The review date cannot be in the future');
      if (existing.collectionMethod === 'permitted_scraping') {
        if (!decision.robotsTxtReviewedAt) throw AppError.invalidField('body.robotsTxtReviewedAt', 'Enter the date robots.txt was reviewed');
        if (decision.accessRestrictions) {
          throw AppError.invalidField('body.accessRestrictions', 'Websites with logins, paywalls, CAPTCHAs or anti-bot measures are never collected: use an official API or feed instead');
        }
      }
    } else {
      if (!decision.notes || decision.notes.trim().length < 3) throw AppError.invalidField('body.notes', 'Give the reason');
      if (decision.status === 'revoked' && existing.permission.status !== 'approved') {
        throw AppError.conflict('Only an approved permission can be revoked.');
      }
    }

    const approved = decision.status === 'approved';
    const userId = actor.userId ? new Types.ObjectId(actor.userId) : null;
    const set: Partial<SourceAttrs> = {
      permission: {
        status: decision.status,
        automatedCollectionAllowed: approved && decision.automatedCollectionAllowed,
        redistributionAllowed: approved && decision.redistributionAllowed,
        historicalAccessAllowed: approved && decision.redistributionAllowed && !!decision.historicalAccessAllowed,
        termsUrl: decision.termsUrl ?? existing.permission.termsUrl,
        termsReviewedAt: day(decision.termsReviewedAt) ?? existing.permission.termsReviewedAt,
        robotsTxtReviewedAt: day(decision.robotsTxtReviewedAt) ?? existing.permission.robotsTxtReviewedAt,
        accessRestrictions: decision.accessRestrictions,
        evidence: decision.evidence ?? existing.permission.evidence,
        notes: decision.notes ?? null,
        decidedBy: userId,
        decidedAt: now,
      },
      updatedBy: userId,
    };
    if (!approved) {
      set.enabled = false;
      set.publishWithoutReview = false;
    }
    let updated = await this.sources.updateById(existing._id, set);
    if (!updated) throw AppError.notFound('Source not found');
    // An approval that no longer allows collection also stops the source.
    if (updated.enabled && enableProblems({ ...updated, retailerArchived: false }).length > 0) {
      updated = (await this.sources.updateById(existing._id, { enabled: false })) ?? updated;
    }
    if (existing.enabled && !updated.enabled) {
      await this.collection.cancelActiveRuns(updated._id, decision.status === 'revoked' ? 'The permission was revoked' : 'The permission no longer allows collection');
    }
    await this.scheduleSync(updated);
    await this.audit.record(actor, {
      action: decision.status === 'approved' ? 'source.permission_approved' : decision.status === 'denied' ? 'source.permission_denied' : 'source.permission_revoked',
      entityType: 'source',
      entityId: existing._id,
      previous: sourceAuditSnapshot(existing),
      next: { ...sourceAuditSnapshot(updated), evidence: updated.permission.evidence, notes: updated.permission.notes },
    });
    return this.get(id);
  }

  async setEnabled(id: string, enabled: boolean, actor: ActorContext): Promise<AdminSourceDto> {
    const existing = await this.findOrThrow(id);
    if (existing.enabled === enabled) return this.get(id);
    if (enabled) {
      const retailer = await this.retailers.findById(existing.retailerId);
      const problems = enableProblems({ ...existing, retailerArchived: !retailer || !!retailer.archivedAt });
      if (problems.length > 0) throw AppError.conflict(`This source cannot be enabled: ${problems.join('; ')}.`);
    }
    const updated = await this.sources.updateById(existing._id, { enabled, updatedBy: actor.userId ? new Types.ObjectId(actor.userId) : null });
    if (!updated) throw AppError.notFound('Source not found');
    if (!enabled) await this.collection.cancelActiveRuns(updated._id, 'The source was disabled');
    await this.scheduleSync(updated);
    await this.audit.record(actor, {
      action: enabled ? 'source.enabled' : 'source.disabled',
      entityType: 'source',
      entityId: existing._id,
      previous: { name: existing.name, enabled: existing.enabled },
      next: { name: updated.name, enabled: updated.enabled },
    });
    return this.get(id);
  }

  /** "Collect now": queues a run (the collectors pick it up). */
  async requestRun(id: string, actor: ActorContext): Promise<SyncRunDto> {
    const source = await this.findOrThrow(id);
    const run = await this.collection.queueRun(source, 'manual', actor.userId ? new Types.ObjectId(actor.userId) : null);
    await this.audit.record(actor, {
      action: 'source.run_requested',
      entityType: 'source',
      entityId: source._id,
      next: { name: source.name, runId: run._id.toString() },
    });
    return this.collection.getRun(run._id.toString());
  }

  /** Only sources that never ran can be deleted; the others are disabled to keep their history. */
  async delete(id: string, actor: ActorContext): Promise<void> {
    const existing = await this.findOrThrow(id);
    if ((await this.collection.countRuns(existing._id)) > 0) {
      throw AppError.conflict('This source has collection history. Disable it instead of deleting it.');
    }
    await this.sources.deleteById(existing._id);
    await this.listings.markSourceObsolete(existing._id, this.clock());
    await this.listings.deleteLinksForSource(existing._id);
    await this.scheduleSync({ ...existing, enabled: false });
    await this.audit.record(actor, { action: 'source.deleted', entityType: 'source', entityId: existing._id, previous: sourceAuditSnapshot(existing) });
  }

  // ================================================================ helpers

  private assertSettings(method: CollectionMethod, adapterKey: string | null, endpointUrl: string | null): void {
    if (method === 'manual' && adapterKey) throw AppError.invalidField('body.adapterKey', 'Offers copied by staff have no collector');
    if (adapterKey && !isAdapterKey(adapterKey)) throw AppError.invalidField('body.adapterKey', 'Choose an existing collector');
    assertEndpointAllowed(endpointUrl);
  }

  private assertPublishWithoutReview(method: CollectionMethod, canApprove: boolean): void {
    if (!canApprove) throw AppError.forbidden('Only a super admin decides that a source publishes without review.');
    if (!TRUSTED_FEED_METHODS.includes(method)) {
      throw AppError.invalidField('body.publishWithoutReview', 'Only official APIs and authorised or partner feeds can publish without review');
    }
  }

  private async uniqueSlug(base: string): Promise<string> {
    const root = (base || 'source').slice(0, 100).replace(/-+$/, '');
    for (let suffix = 1; suffix < 100; suffix += 1) {
      const candidate = suffix === 1 ? root : `${root}-${suffix}`;
      if (!(await this.sources.findBySlug(candidate))) return candidate;
    }
    return `${root}-${Date.now().toString(36)}`;
  }

  private async findOrThrow(id: string): Promise<SourceRecord> {
    const source = Types.ObjectId.isValid(id) ? await this.sources.findById(id) : null;
    if (!source) throw AppError.notFound('Source not found');
    return source;
  }

  private async toDtos(records: SourceRecord[]): Promise<AdminSourceDto[]> {
    if (records.length === 0) return [];
    const ids = (values: (Types.ObjectId | null)[]) => [...new Map(values.filter((v): v is Types.ObjectId => !!v).map((v) => [v.toString(), v])).values()];
    const [retailers, users, active] = await Promise.all([
      this.retailers.findByIds(ids(records.map((record) => record.retailerId))),
      this.users.findByIds(ids(records.map((record) => record.permission.decidedBy))),
      this.collection.activeRuns(records.map((record) => record._id)),
    ]);
    const retailersById = new Map<string, RetailerRecord>(retailers.map((retailer) => [retailer._id.toString(), retailer]));
    const usersById = new Map(users.map((user) => [user._id.toString(), user]));
    return records.map((record) => {
      const decidedBy = record.permission.decidedBy ? usersById.get(record.permission.decidedBy.toString()) : undefined;
      const run = active.get(record._id.toString());
      const activeRun: ActiveRunSummary | null = run
        ? { id: run._id.toString(), status: run.status as 'queued' | 'running', trigger: run.trigger, queuedAt: run.queuedAt.toISOString(), startedAt: run.startedAt?.toISOString() ?? null }
        : null;
      return toAdminSourceDto(record, retailersById.get(record.retailerId.toString()), decidedBy ? { id: decidedBy._id.toString(), name: decidedBy.name } : null, activeRun);
    });
  }
}

export const sourceService = new SourceService();
