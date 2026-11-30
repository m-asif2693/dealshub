/** Mirrors the data-collection DTOs of the API (backend/src/modules/sources|collection|listing-reviews). */

export type CollectionMethod = "official_api" | "authorized_feed" | "partner_feed" | "permitted_scraping" | "manual";
export type PermissionStatus = "pending" | "approved" | "denied" | "revoked";
export type SyncRunStatus = "queued" | "running" | "succeeded" | "partially_succeeded" | "failed" | "cancelled";
export type ListingReviewStatus = "pending" | "linked" | "created" | "ignored" | "obsolete";

export const COLLECTION_METHOD_LABELS: Record<CollectionMethod, string> = {
  official_api: "Official retailer API",
  authorized_feed: "Authorised data feed",
  partner_feed: "Partner feed",
  permitted_scraping: "Website collection with written permission",
  manual: "Copied by staff (no collector)",
};

/** Methods whose offers may go live without a person's review, once a super admin allows it. */
export const TRUSTED_FEED_METHODS: CollectionMethod[] = ["official_api", "authorized_feed", "partner_feed"];

export const PERMISSION_STATUS_LABELS: Record<PermissionStatus, string> = {
  pending: "Waiting for a decision",
  approved: "Approved",
  denied: "Denied",
  revoked: "Revoked",
};

export const SYNC_RUN_STATUS_LABELS: Record<SyncRunStatus, string> = {
  queued: "Queued",
  running: "Running",
  succeeded: "Succeeded",
  partially_succeeded: "Some records refused",
  failed: "Failed",
  cancelled: "Cancelled",
};

export const LISTING_REVIEW_STATUS_LABELS: Record<ListingReviewStatus, string> = {
  pending: "Waiting for a reviewer",
  linked: "Linked to a product",
  created: "New product created",
  ignored: "Set aside",
  obsolete: "Obsolete",
};

export interface AdminSource {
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
    /** Expired flyers from this source may stay listed. */
    historicalAccessAllowed: boolean;
    termsUrl: string | null;
    termsReviewedAt: string | null;
    robotsTxtReviewedAt: string | null;
    accessRestrictions: boolean;
    evidence: string | null;
    notes: string | null;
    decidedBy: { id: string; name: string } | null;
    decidedAt: string | null;
  };
  enabled: boolean;
  enableProblems: string[];
  activeRun: { id: string; status: "queued" | "running"; trigger: "schedule" | "manual"; queuedAt: string; startedAt: string | null } | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  /** Only on the detail endpoint. */
  nextRunAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SourceOptions {
  collectionMethods: { value: CollectionMethod; label: string }[];
  adapters: { key: string; label: string; methods: CollectionMethod[] }[];
}

export interface SyncRunCounts {
  fetched: number;
  rejectedByCollector: number;
  submitted: number;
  created: number;
  reverified: number;
  unchanged: number;
  held: number;
  rejected: number;
  superseded: number;
  flyersCreated: number;
  flyersReverified: number;
}

export interface SyncRun {
  id: string;
  source: { id: string; name: string } | null;
  retailer: { id: string; name: string } | null;
  adapterKey: string;
  trigger: "schedule" | "manual";
  status: SyncRunStatus;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  heartbeatAt: string | null;
  collectorId: string | null;
  counts: SyncRunCounts;
  errorMessage: string | null;
}

export interface IngestionRejection {
  id: string;
  syncRunId: string;
  externalId: string | null;
  stage: "collector" | "api";
  reasons: { path: string | null; message: string }[];
  record: unknown;
  createdAt: string;
}

export interface ListingReview {
  id: string;
  status: ListingReviewStatus;
  decision: "needs_review" | "no_match";
  source: { id: string; name: string } | null;
  retailer: { id: string; name: string; countryCode: string } | null;
  listing: { name: string; brand: string | null; size: string | null; barcode: string | null; url: string | null };
  externalProductId: string | null;
  candidates: {
    product: { id: string; displayName: string; slug: string; size: string | null; archived: boolean } | null;
    verdict: "exact" | "probable" | "alternative";
    score: number;
    reasons: string[];
    differences: string[];
  }[];
  heldOffers: { externalId: string; salePrice: string | null; regularPrice: string | null; currencyCode: string | null; expiryDate: string | null; receivedAt: string }[];
  resolvedProduct: { id: string; displayName: string } | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BrandAlias {
  id: string;
  alias: string;
  brand: string;
  createdAt: string;
}
