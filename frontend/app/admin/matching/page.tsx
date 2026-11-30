import { GitCompareIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { DuplicateScanButton } from "@/components/admin/duplicate-scan-button";
import { MatchingNav } from "@/components/admin/matching-nav";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { ReviewStatusBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getDuplicateScanStatus, listMatchReviews } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { type DuplicateScanStatus, MATCH_REVIEW_SOURCE_LABELS, type ReviewProductSummary } from "@/types/admin";

export const metadata: Metadata = { title: "Matching" };

const TABS = [
  { status: "pending", label: "Waiting for review" },
  { status: "resolved", label: "Resolved" },
  { status: "all", label: "All" },
] as const;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function MatchingPage({ searchParams }: PageProps<"/admin/matching">) {
  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Matching"
        description="Products that may be the same item. Barcode matches are certain; everything else is decided by a person. Different sizes or brands are never treated as the same product."
      />
      <MatchingNav />
      <Suspense fallback={<AdminContentSkeleton />}>
        <ReviewQueue searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function ScanStatusCard({ status, canReview }: { status: DuplicateScanStatus; canReview: boolean }) {
  let summary: string;
  if (!status.available) summary = "Background jobs are not available right now (Redis is not reachable).";
  else if (status.state === "running") summary = "A duplicate check is running.";
  else if (status.state === "queued") summary = "A duplicate check is queued.";
  else if (status.lastRun) {
    summary = `Last check ${formatDateTime(status.lastRun.finishedAt)}: ${status.lastRun.checked} products checked, ${status.lastRun.reviewsRaised} new possible duplicate${status.lastRun.reviewsRaised === 1 ? "" : "s"}.`;
  } else summary = "No duplicate check has run yet.";
  return (
    <Card>
      <CardHeader>
        <CardTitle>Duplicate check</CardTitle>
        <CardDescription>
          Every night the whole catalogue is compared again, so look-alikes created by edits or imports are not missed.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p role="status">{summary}</p>
        {status.lastFailure ? <p className="text-destructive">The last check failed {formatDateTime(status.lastFailure.failedAt)}.</p> : null}
        {status.nextScheduledAt ? <p className="text-muted-foreground">Next scheduled check: {formatDateTime(status.nextScheduledAt)}.</p> : null}
        {canReview ? <DuplicateScanButton disabled={!status.available} /> : null}
      </CardContent>
    </Card>
  );
}

function ProductCell({ product }: { product: ReviewProductSummary | null }) {
  if (!product) return <span className="text-muted-foreground">Deleted product</span>;
  return (
    <span className="flex items-center gap-2">
      {product.thumbnailUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={product.thumbnailUrl} alt="" className="size-8 shrink-0 rounded border bg-white object-contain" />
      ) : null}
      <span>
        {product.displayName}
        {product.size ? <span className="text-muted-foreground"> · {product.size}</span> : null}
        {product.status !== "active" ? <span className="text-muted-foreground"> ({product.status})</span> : null}
      </span>
    </span>
  );
}

async function ReviewQueue({ searchParams }: { searchParams: PageProps<"/admin/matching">["searchParams"] }) {
  const params = await searchParams;
  const statusParam = one(params.status);
  const status = TABS.find((tab) => tab.status === statusParam)?.status ?? "pending";
  const page = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);
  const [user, reviews, scan] = await Promise.all([getCurrentUser(), listMatchReviews({ status, page, pageSize: 25 }), getDuplicateScanStatus()]);

  return (
    <div className="grid gap-6">
      <ScanStatusCard status={scan} canReview={can(user, "matches:review")} />

      <nav aria-label="Review status" className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <Link
            key={tab.status}
            href={tab.status === "pending" ? "/admin/matching" : `/admin/matching?status=${tab.status}`}
            aria-current={tab.status === status ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              tab.status === status ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      {reviews.items.length === 0 ? (
        <EmptyState
          icon={GitCompareIcon}
          title={status === "pending" ? "Nothing waiting for review" : "No reviews here yet"}
          description="Possible duplicates appear here when a product is edited to look like another one, or when the nightly check finds look-alikes."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>May be the same as</TableHead>
                <TableHead className="text-right">Score</TableHead>
                <TableHead>Raised</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reviews.items.map((review) => (
                <TableRow key={review.id}>
                  <TableCell>
                    <ProductCell product={review.product} />
                  </TableCell>
                  <TableCell>
                    <ProductCell product={review.candidate} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{Math.round(review.score * 100)}%</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {MATCH_REVIEW_SOURCE_LABELS[review.source] ?? review.source}
                    <span className="block">{formatDateTime(review.createdAt)}</span>
                  </TableCell>
                  <TableCell>
                    <ReviewStatusBadge status={review.status} />
                  </TableCell>
                  <TableCell>
                    <Link href={`/admin/matching/${review.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {review.status === "pending" ? "Review" : "View"}
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks meta={reviews.meta} basePath="/admin/matching" query={{ status: status === "pending" ? undefined : status }} />
    </div>
  );
}
