import { Badge } from "@/components/ui/badge";
import {
  type IntegrationStatus,
  INTEGRATION_STATUS_LABELS,
  MATCH_REVIEW_STATUS_LABELS,
  MATCH_VERDICT_LABELS,
  type MatchReviewStatus,
  type MatchVerdict,
} from "@/types/admin";
import { DEAL_STATUS_LABELS, type DealStatus } from "@/types/deals";
import { FLYER_STATUS_LABELS, FLYER_TIMING_LABELS, type FlyerStatus, type FlyerTiming } from "@/types/flyers";
import {
  LISTING_REVIEW_STATUS_LABELS,
  type ListingReviewStatus,
  PERMISSION_STATUS_LABELS,
  type PermissionStatus,
  SYNC_RUN_STATUS_LABELS,
  type SyncRunStatus,
} from "@/types/sources";

/** Whether a retailer or store shows on the public website. */
export function VisibilityBadge({ enabled, archived }: { enabled: boolean; archived: boolean }) {
  if (archived) return <Badge variant="secondary">Archived</Badge>;
  return enabled ? <Badge>Enabled</Badge> : <Badge variant="outline">Disabled</Badge>;
}

export function IntegrationStatusBadge({ status }: { status: IntegrationStatus }) {
  const variant = status === "integrated" || status === "approved" ? "default" : status === "blocked" ? "destructive" : "outline";
  return <Badge variant={variant}>{INTEGRATION_STATUS_LABELS[status]}</Badge>;
}

export function HoursBadge({ hours }: { hours: { verified: boolean } | null }) {
  if (!hours) return <span className="text-muted-foreground">Not entered</span>;
  return hours.verified ? <Badge>Verified</Badge> : <Badge variant="outline">Not verified</Badge>;
}

/** A product's state: merged products are retired for good, the others follow VisibilityBadge. */
export function ProductStatusBadge({ product }: { product: { enabled: boolean; archived: boolean; merged: unknown } }) {
  if (product.merged) return <Badge variant="secondary">Merged</Badge>;
  return <VisibilityBadge enabled={product.enabled} archived={product.archived} />;
}

export function VerdictBadge({ verdict }: { verdict: MatchVerdict }) {
  const variant = verdict === "exact" ? "default" : verdict === "probable" ? "outline" : "secondary";
  return <Badge variant={variant}>{MATCH_VERDICT_LABELS[verdict]}</Badge>;
}

export function ReviewStatusBadge({ status }: { status: MatchReviewStatus }) {
  const variant = status === "pending" ? "outline" : status === "merged" ? "default" : "secondary";
  return <Badge variant={variant}>{MATCH_REVIEW_STATUS_LABELS[status]}</Badge>;
}

/** A deal's lifecycle state; only "Active" offers can be on the website. */
export function DealStatusBadge({ status }: { status: DealStatus }) {
  const variant = status === "active" ? "default" : status === "pending_review" ? "outline" : status === "rejected" ? "destructive" : "secondary";
  return <Badge variant={variant}>{DEAL_STATUS_LABELS[status]}</Badge>;
}

/** A source's permission record; only "Approved" lets it run. */
export function PermissionBadge({ status }: { status: PermissionStatus }) {
  const variant = status === "approved" ? "default" : status === "pending" ? "outline" : "destructive";
  return <Badge variant={variant}>{PERMISSION_STATUS_LABELS[status]}</Badge>;
}

export function SyncRunStatusBadge({ status }: { status: SyncRunStatus }) {
  const variant =
    status === "succeeded" ? "default" : status === "failed" ? "destructive" : status === "queued" || status === "running" ? "outline" : "secondary";
  return <Badge variant={variant}>{SYNC_RUN_STATUS_LABELS[status]}</Badge>;
}

export function ListingReviewStatusBadge({ status }: { status: ListingReviewStatus }) {
  const variant = status === "pending" ? "outline" : status === "ignored" || status === "obsolete" ? "secondary" : "default";
  return <Badge variant={variant}>{LISTING_REVIEW_STATUS_LABELS[status]}</Badge>;
}

export function FlyerStatusBadge({ status }: { status: FlyerStatus }) {
  const variant = status === "published" ? "default" : status === "withdrawn" ? "secondary" : "outline";
  return <Badge variant={variant}>{FLYER_STATUS_LABELS[status]}</Badge>;
}

export function FlyerTimingBadge({ timing }: { timing: FlyerTiming }) {
  return <Badge variant={timing === "current" ? "secondary" : "outline"}>{FLYER_TIMING_LABELS[timing]}</Badge>;
}
