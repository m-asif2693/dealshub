import { CheckIcon, MinusIcon, XIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { AdminPageHeader } from "@/components/admin/page-header";
import { ProductComparison } from "@/components/admin/product-comparison";
import { ReviewStatusBadge, VerdictBadge } from "@/components/admin/status-badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { resolveMatchReviewAction } from "@/features/admin/match-review-actions";
import { formatDateTime } from "@/lib/format";
import { getMatchReview } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { MATCH_REVIEW_SOURCE_LABELS, type MatchComparison } from "@/types/admin";

export const metadata: Metadata = { title: "Match review" };

type Props = PageProps<"/admin/matching/[reviewId]">;

export default function MatchReviewPage({ params }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <ReviewDetails params={params} />
    </Suspense>
  );
}

function ComparisonSummary({ comparison }: { comparison: MatchComparison }) {
  const groups = [
    { items: comparison.reasons, icon: CheckIcon, label: "Agrees", className: "text-foreground" },
    { items: comparison.differences, icon: MinusIcon, label: "Differs", className: "text-muted-foreground" },
    { items: comparison.conflicts, icon: XIcon, label: "Rules out a match", className: "text-destructive" },
  ];
  return (
    <div className="grid gap-3 text-sm">
      <p className="flex flex-wrap items-center gap-2">
        <VerdictBadge verdict={comparison.verdict} />
        <span className="text-muted-foreground">{Math.round(comparison.score * 100)}% match</span>
      </p>
      {groups.map(({ items, icon: Icon, label, className }) =>
        items.length > 0 ? (
          <ul key={label} aria-label={label} className={`grid gap-1 ${className}`}>
            {items.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
        ) : null,
      )}
    </div>
  );
}

async function ReviewDetails({ params }: Pick<Props, "params">) {
  const { reviewId } = await params;
  if (!/^[a-f\d]{24}$/i.test(reviewId)) notFound();
  const [user, review] = await Promise.all([getCurrentUser(), getMatchReview(reviewId)]);
  if (!review) notFound();

  const a = review.productDetails;
  const b = review.candidateDetails;
  const bothActive = !!a && !!b && !a.merged && !b.merged && !a.archived && !b.archived;
  const canDecide = can(user, "matches:review") && review.status === "pending";
  const fields = (decision: "merge" | "distinct", keepProductId?: string) => ({
    reviewId: review.id,
    decision,
    ...(keepProductId ? { keepProductId } : {}),
  });

  return (
    <div className="grid max-w-5xl gap-8">
      <AdminPageHeader
        title="Possible duplicate"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <ReviewStatusBadge status={review.status} />
            <span>
              Raised {MATCH_REVIEW_SOURCE_LABELS[review.source]?.toLowerCase() ?? review.source} on {formatDateTime(review.createdAt)}
            </span>
          </span>
        }
        actions={
          <Link href="/admin/matching" className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            Back to the queue
          </Link>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Why these were flagged</CardTitle>
          <CardDescription>
            {review.current ? "As the two products stand now." : "When the review was raised."} Products can only be the same
            when brand, size and variant agree.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {review.current ? (
            <ComparisonSummary comparison={review.current} />
          ) : (
            <ComparisonSummary
              comparison={{ verdict: review.verdict, method: "similarity", score: review.score, nameSimilarity: review.score, reasons: review.reasons, differences: review.differences, conflicts: [] }}
            />
          )}
        </CardContent>
      </Card>

      <ProductComparison products={[a, b]} headings={["Flagged product", "Existing product"]} />

      {canDecide ? (
        <Card>
          <CardHeader>
            <CardTitle>Your decision</CardTitle>
            <CardDescription>
              Same product: choose which record to keep; the other is merged into it (its barcodes move over and its page
              redirects). Different products: the pair is never flagged again.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-start gap-3">
            {bothActive && a && b ? (
              <>
                <ConfirmAction
                  action={resolveMatchReviewAction}
                  fields={fields("merge", a.id)}
                  triggerLabel={`Same product: keep “${a.displayName}”`}
                  title="Merge these products?"
                  description={`“${b.displayName}” will be merged into “${a.displayName}”. Merges cannot be undone.`}
                  confirmLabel="Merge"
                  destructive
                />
                <ConfirmAction
                  action={resolveMatchReviewAction}
                  fields={fields("merge", b.id)}
                  triggerLabel={`Same product: keep “${b.displayName}”`}
                  title="Merge these products?"
                  description={`“${a.displayName}” will be merged into “${b.displayName}”. Merges cannot be undone.`}
                  confirmLabel="Merge"
                  destructive
                />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">One of the products is archived, merged or deleted, so they cannot be merged.</p>
            )}
            <ConfirmAction
              action={resolveMatchReviewAction}
              fields={fields("distinct")}
              triggerLabel="Different products"
              title="Record these as different products?"
              description="Both products stay as they are and this pair will not be flagged again."
              confirmLabel="They are different"
            />
          </CardContent>
        </Card>
      ) : review.status !== "pending" ? (
        <Card>
          <CardHeader>
            <CardTitle>Decision</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-1 text-sm">
            <p>
              <ReviewStatusBadge status={review.status} />
            </p>
            {review.resolvedBy ? (
              <p>
                By {review.resolvedBy.name}
                {review.resolvedAt ? ` on ${formatDateTime(review.resolvedAt)}` : ""}.
              </p>
            ) : review.resolvedAt ? (
              <p>On {formatDateTime(review.resolvedAt)}.</p>
            ) : null}
            {review.resolutionNote ? <p className="text-muted-foreground">{review.resolutionNote}</p> : null}
          </CardContent>
        </Card>
      ) : (
        <p className="text-sm text-muted-foreground">Your role can view reviews but not decide them.</p>
      )}
    </div>
  );
}
