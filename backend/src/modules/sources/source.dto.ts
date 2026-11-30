import type { RetailerRecord } from '../retailers/retailer.model';
import { ADAPTERS, type CollectionMethod, enableProblems, isAdapterKey, type PermissionStatus } from './source-rules';
import type { SourceRecord } from './source.model';

type Ref = { id: string; name: string };

export interface ActiveRunSummary {
  id: string;
  status: 'queued' | 'running';
  trigger: 'schedule' | 'manual';
  queuedAt: string;
  startedAt: string | null;
}

export interface AdminSourceDto {
  id: string;
  name: string;
  slug: string;
  retailer: { id: string; name: string; countryCode: string; archived: boolean } | null;
  countryCode: string;
  collectionMethod: CollectionMethod;
  adapterKey: string | null;
  adapterLabel: string | null;
  endpointUrl: string | null;
  requestsPerMinute: number;
  schedule: { cron: string; timezone: string } | null;
  staleAfterHours: number;
  publishWithoutReview: boolean;
  notes: string | null;
  permission: {
    status: PermissionStatus;
    automatedCollectionAllowed: boolean;
    redistributionAllowed: boolean;
    historicalAccessAllowed: boolean;
    termsUrl: string | null;
    /** Calendar dates ("2026-11-20"). */
    termsReviewedAt: string | null;
    robotsTxtReviewedAt: string | null;
    accessRestrictions: boolean;
    evidence: string | null;
    notes: string | null;
    decidedBy: Ref | null;
    decidedAt: string | null;
  };
  enabled: boolean;
  /** Why it cannot be enabled (empty when it can). */
  enableProblems: string[];
  activeRun: ActiveRunSummary | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  createdAt: string;
  updatedAt: string;
}

export function isoDay(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export function toAdminSourceDto(
  source: SourceRecord,
  retailer: RetailerRecord | undefined,
  decidedBy: Ref | null,
  activeRun: ActiveRunSummary | null,
): AdminSourceDto {
  return {
    id: source._id.toString(),
    name: source.name,
    slug: source.slug,
    retailer: retailer
      ? { id: retailer._id.toString(), name: retailer.name, countryCode: retailer.countryCode, archived: !!retailer.archivedAt }
      : null,
    countryCode: source.countryCode,
    collectionMethod: source.collectionMethod,
    adapterKey: source.adapterKey,
    adapterLabel: isAdapterKey(source.adapterKey) ? ADAPTERS[source.adapterKey].label : null,
    endpointUrl: source.endpointUrl,
    requestsPerMinute: source.requestsPerMinute,
    schedule: source.schedule ? { cron: source.schedule.cron, timezone: source.schedule.timezone } : null,
    staleAfterHours: source.staleAfterHours,
    publishWithoutReview: source.publishWithoutReview,
    notes: source.notes,
    permission: {
      status: source.permission.status,
      automatedCollectionAllowed: source.permission.automatedCollectionAllowed,
      redistributionAllowed: source.permission.redistributionAllowed,
      historicalAccessAllowed: source.permission.historicalAccessAllowed ?? false,
      termsUrl: source.permission.termsUrl,
      termsReviewedAt: isoDay(source.permission.termsReviewedAt),
      robotsTxtReviewedAt: isoDay(source.permission.robotsTxtReviewedAt),
      accessRestrictions: source.permission.accessRestrictions,
      evidence: source.permission.evidence,
      notes: source.permission.notes,
      decidedBy,
      decidedAt: source.permission.decidedAt ? source.permission.decidedAt.toISOString() : null,
    },
    enabled: source.enabled,
    enableProblems: enableProblems({ ...source, retailerArchived: !retailer || !!retailer.archivedAt }),
    activeRun,
    lastRunAt: source.lastRunAt ? source.lastRunAt.toISOString() : null,
    lastSuccessAt: source.lastSuccessAt ? source.lastSuccessAt.toISOString() : null,
    lastFailureAt: source.lastFailureAt ? source.lastFailureAt.toISOString() : null,
    lastError: source.lastError,
    consecutiveFailures: source.consecutiveFailures,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  };
}

/** Fields recorded in the audit log for source changes. */
export function sourceAuditSnapshot(source: SourceRecord): Record<string, unknown> {
  return {
    name: source.name,
    collectionMethod: source.collectionMethod,
    adapterKey: source.adapterKey,
    endpointUrl: source.endpointUrl,
    requestsPerMinute: source.requestsPerMinute,
    schedule: source.schedule ? `${source.schedule.cron} (${source.schedule.timezone})` : null,
    staleAfterHours: source.staleAfterHours,
    publishWithoutReview: source.publishWithoutReview,
    enabled: source.enabled,
    permissionStatus: source.permission.status,
    automatedCollectionAllowed: source.permission.automatedCollectionAllowed,
    redistributionAllowed: source.permission.redistributionAllowed,
    historicalAccessAllowed: source.permission.historicalAccessAllowed ?? false,
  };
}
