import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { ListingCreateForm } from "@/components/admin/listing-create-form";
import { MatchingNav } from "@/components/admin/matching-nav";
import { AdminPageHeader } from "@/components/admin/page-header";
import { ListingReviewStatusBadge, VerdictBadge } from "@/components/admin/status-badges";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { resolveListingAction } from "@/features/admin/source-actions";
import { formatDateTime } from "@/lib/format";
import { getAdminCategoryTree, getListingReview, listAdminProducts } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Collected listing" };

type Props = PageProps<"/admin/matching/listings/[reviewId]">;

const DECIDED: Record<string, string> = {
  link: "Listing linked. Its held offers were sent to the deal review queue, and later offers for it are matched at once.",
  create: "Product created and linked. Its held offers were sent to the deal review queue.",
  ignore: "Listing set aside. Later offers for it are refused.",
};

export default function ListingReviewPage({ params, searchParams }: Props) {
  return (
    <div className="grid max-w-4xl gap-6">
      <Suspense fallback={<AdminContentSkeleton />}>
        <ListingReviewDetails params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ListingReviewDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ reviewId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(reviewId)) notFound();
  const [user, review] = await Promise.all([getCurrentUser(), getListingReview(reviewId)]);
  if (!review) notFound();
  const canReview = can(user, "matches:review") && review.status === "pending";
  const canCreate = canReview && can(user, "products:write");
  const q = (Array.isArray(query.q) ? query.q[0] : query.q)?.trim().slice(0, 100) || undefined;
  const [search, categories] = await Promise.all([
    canReview && q ? listAdminProducts({ q, status: "active", pageSize: 10 }) : Promise.resolve(null),
    canCreate ? getAdminCategoryTree() : Promise.resolve([]),
  ]);
  const decided = typeof query.decided === "string" ? DECIDED[query.decided] : undefined;
  const title = [review.listing.brand, review.listing.name].filter(Boolean).join(" ");
  const link = (productId: string, name: string, label: string) => (
    <ConfirmAction
      action={resolveListingAction}
      fields={{ reviewId: review.id, decision: "link", productId }}
      triggerLabel={label}
      title={`Link to “${name}”?`}
      description="The listing is treated as this product from now on, and its held offers go to the deal review queue."
      confirmLabel="Link"
    />
  );

  return (
    <>
      <AdminPageHeader
        title={title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <ListingReviewStatusBadge status={review.status} />
            <span>
              {review.source?.name ?? "Deleted source"} · {review.retailer?.name ?? "Unknown retailer"}
            </span>
          </span>
        }
      />
      <MatchingNav />
      {decided ? (
        <Alert>
          <AlertDescription>{decided}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>As the source lists it</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
            {(
              [
                ["Name", review.listing.name],
                ["Brand", review.listing.brand ?? "Not stated"],
                ["Size", review.listing.size ?? "Not stated"],
                ["Barcode", review.listing.barcode ?? "None"],
                ["Source's product id", review.externalProductId ?? "None"],
              ] as [string, string][]
            ).map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {review.heldOffers.length > 0 ? (
            <div>
              <h3 className="text-sm font-medium">Offers waiting ({review.heldOffers.length})</h3>
              <ul className="mt-1 text-sm text-muted-foreground">
                {review.heldOffers.map((offer) => (
                  <li key={offer.externalId}>
                    {offer.salePrice ? `${offer.salePrice} ${offer.currencyCode ?? ""}` : "No price"}
                    {offer.regularPrice ? ` (regular ${offer.regularPrice})` : ""}
                    {offer.expiryDate ? ` · until ${offer.expiryDate}` : ""} · received {formatDateTime(offer.receivedAt)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {review.resolvedAt ? (
            <p className="text-sm">
              Decided {formatDateTime(review.resolvedAt)}
              {review.resolvedProduct ? (
                <>
                  {": "}
                  <Link href={`/admin/products/${review.resolvedProduct.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                    {review.resolvedProduct.displayName}
                  </Link>
                </>
              ) : null}
              {review.resolutionNote ? ` (${review.resolutionNote})` : ""}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Similar catalogue products</CardTitle>
          <CardDescription>
            {review.candidates.length === 0 ? "Nothing similar is in the catalogue." : "Different sizes or brands are never the same product."}
          </CardDescription>
        </CardHeader>
        {review.candidates.length > 0 ? (
          <CardContent>
            <ul className="grid gap-3">
              {review.candidates.map((candidate, index) => (
                <li key={candidate.product?.id ?? index} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_auto] sm:items-start">
                  <div className="grid gap-1 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      {candidate.product ? (
                        <Link href={`/admin/products/${candidate.product.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                          {candidate.product.displayName}
                        </Link>
                      ) : (
                        <span className="font-medium">Deleted product</span>
                      )}
                      <span className="text-muted-foreground">{candidate.product?.size}</span>
                      <VerdictBadge verdict={candidate.verdict} />
                    </p>
                    {candidate.reasons.length > 0 ? <p className="text-muted-foreground">Same: {candidate.reasons.join("; ")}</p> : null}
                    {candidate.differences.length > 0 ? <p className="text-muted-foreground">Different: {candidate.differences.join("; ")}</p> : null}
                  </div>
                  {canReview && candidate.product && !candidate.product.archived ? link(candidate.product.id, candidate.product.displayName, "Same product") : null}
                </li>
              ))}
            </ul>
          </CardContent>
        ) : null}
      </Card>

      {canReview ? (
        <Card>
          <CardHeader>
            <CardTitle>Decide</CardTitle>
            <CardDescription>Link the listing to the right product, create the product, or set the listing aside.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <div className="grid gap-3">
              <form method="get" role="search" className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="grid flex-1 gap-1.5 text-sm font-medium">
                  Find another product (name, brand or barcode)
                  <Input name="q" defaultValue={q ?? ""} maxLength={100} />
                </label>
                <Button type="submit" variant="outline">
                  Search
                </Button>
              </form>
              {search ? (
                search.items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No active product matches “{q}”.</p>
                ) : (
                  <ul className="grid gap-2">
                    {search.items.map((product) => (
                      <li key={product.id} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                        <span className="text-sm">
                          <span className="font-medium">{product.displayName}</span> <span className="text-muted-foreground">{product.size?.display}</span>
                        </span>
                        {link(product.id, product.displayName, "Link to this product")}
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </div>
            {canCreate ? (
              <details className="rounded-lg border p-4" open={review.decision === "no_match"}>
                <summary className="cursor-pointer font-medium">Create a new product from this listing</summary>
                <div className="mt-4">
                  <ListingCreateForm review={review} categories={categories} />
                </div>
              </details>
            ) : null}
            <div>
              <ConfirmAction
                action={resolveListingAction}
                fields={{ reviewId: review.id, decision: "ignore" }}
                triggerLabel="Set aside"
                destructive
                title="Set this listing aside?"
                description="For listings that are not products DealsHub lists (gift cards, services...). Its held offers are dropped and later offers for it are refused."
                confirmLabel="Set aside"
              >
                <label className="grid gap-1.5 text-sm font-medium">
                  Reason
                  <Textarea name="note" rows={2} maxLength={500} />
                </label>
              </ConfirmAction>
            </div>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
