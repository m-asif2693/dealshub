import { ListChecksIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { MatchingNav } from "@/components/admin/matching-nav";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { ListingReviewStatusBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listListingReviews } from "@/services/server/admin-service";

export const metadata: Metadata = { title: "Collected listings" };

type SearchParams = PageProps<"/admin/matching/listings">["searchParams"];

const TABS = [
  { status: "pending", label: "Waiting for a reviewer" },
  { status: "resolved", label: "Decided" },
] as const;

export default function ListingsPage({ searchParams }: PageProps<"/admin/matching/listings">) {
  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Collected listings"
        description="Offers a source sent for products DealsHub could not match with certainty. Their offers wait here until a reviewer links the listing to a product, creates the product, or sets it aside."
      />
      <MatchingNav />
      <Suspense fallback={<AdminContentSkeleton />}>
        <Listings searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Listings({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const statusParam = Array.isArray(params.status) ? params.status[0] : params.status;
  const status = statusParam === "resolved" ? "resolved" : "pending";
  const page = Math.max(1, Number.parseInt((Array.isArray(params.page) ? params.page[0] : params.page) ?? "1", 10) || 1);
  const result = await listListingReviews({ status, page, pageSize: 25 });

  return (
    <div className="grid gap-4">
      <nav aria-label="Listing status" className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <Link
            key={tab.status}
            href={tab.status === "pending" ? "/admin/matching/listings" : "/admin/matching/listings?status=resolved"}
            aria-current={tab.status === status ? "page" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm", tab.status === status ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted")}
          >
            {tab.label}
            {tab.status === "pending" ? <span className="text-muted-foreground"> ({result.pending})</span> : null}
          </Link>
        ))}
      </nav>
      {result.items.length === 0 ? (
        <EmptyState
          icon={ListChecksIcon}
          title={status === "pending" ? "Nothing to match" : "No decisions yet"}
          description="Collected offers for products DealsHub recognises with certainty (barcode, an earlier decision, or an exact match) become deals directly."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Listing</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Finding</TableHead>
                <TableHead className="text-right">Offers held</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((review) => (
                <TableRow key={review.id}>
                  <TableCell className="min-w-56 whitespace-normal">
                    <Link href={`/admin/matching/listings/${review.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {[review.listing.brand, review.listing.name].filter(Boolean).join(" ")}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{[review.listing.size, review.listing.barcode].filter(Boolean).join(" · ")}</span>
                  </TableCell>
                  <TableCell className="whitespace-normal">{review.source?.name ?? "Deleted source"}</TableCell>
                  <TableCell>
                    {review.status === "pending" ? (review.decision === "needs_review" ? "Similar products found" : "Nothing similar") : <ListingReviewStatusBadge status={review.status} />}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{review.heldOffers.length}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatDateTime(review.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks meta={result.meta} basePath="/admin/matching/listings" query={{ status: status === "pending" ? undefined : status }} />
    </div>
  );
}
