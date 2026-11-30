import { ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { ActivityList } from "@/components/admin/activity-list";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { DealForm } from "@/components/admin/deal-form";
import { DealReviewActions } from "@/components/admin/deal-review-actions";
import { AdminPageHeader } from "@/components/admin/page-header";
import { DealStatusBadge } from "@/components/admin/status-badges";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dealDates, dealPlace, dealPrice, dealSaving } from "@/features/admin/deal-display";
import { formatDateTime, formatUnitPrice } from "@/lib/format";
import {
  getAdminDeal,
  getAdminLocations,
  getAdminProduct,
  listAuditLogs,
  listRetailerOptions,
  listStoreOptions,
} from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import type { AdminDeal } from "@/types/admin";
import { DEAL_STATUS_LABELS, PROMOTION_LABELS } from "@/types/deals";

export const metadata: Metadata = { title: "Deal" };

type Props = PageProps<"/admin/deals/[dealId]">;

export default function AdminDealPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <DealDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function Summary({ deal }: { deal: AdminDeal }) {
  const rows: [string, ReactNode][] = [
    ["Offer", `${PROMOTION_LABELS[deal.promotionType]}${deal.conditions ? ` (${deal.conditions})` : ""}`],
    ["Price", dealPrice(deal)],
    ["Regular price", dealSaving(deal) ?? "Not stated by the source (no discount shown)"],
    ["Unit price", deal.unitPrice ? formatUnitPrice(deal.unitPrice, deal.currencyCode) : "Not available"],
    ["Retailer", deal.retailer.name],
    ["Applies to", dealPlace(deal)],
    ["Cities covered", deal.cities.map((city) => city.name).join(", ") || "None"],
    ["Dates", `${dealDates(deal)} (${deal.timezone})`],
    [
      "Source",
      <span key="source" className="grid gap-1">
        {deal.source.sourceUrl ? (
          <a href={deal.source.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 break-all text-primary underline-offset-4 hover:underline">
            {deal.source.sourceUrl} <ExternalLinkIcon className="size-3.5 shrink-0" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        ) : null}
        {deal.source.note ? <span className="whitespace-pre-line">{deal.source.note}</span> : null}
        {deal.source.flyer ? (
          <span>
            From the flyer{" "}
            <Link href={`/admin/flyers/${deal.source.flyer.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
              {deal.source.flyer.title}
            </Link>{" "}
            ({deal.source.flyer.startDate} to {deal.source.flyer.expiryDate}){deal.source.flyer.page ? `, page ${deal.source.flyer.page}` : ""}
          </span>
        ) : null}
      </span>,
    ],
    ["Last verified", deal.lastVerifiedAt ? `${formatDateTime(deal.lastVerifiedAt)}${deal.verifiedBy ? ` by ${deal.verifiedBy.name}` : ""}` : "Not yet"],
    ["Published", deal.publishedAt ? formatDateTime(deal.publishedAt) : "Never"],
  ];
  if (deal.title) rows.splice(1, 0, ["Headline", deal.title]);
  if (deal.description) rows.splice(2, 0, ["Details", deal.description]);
  if (deal.rejectionReason) rows.push(["Rejection reason", deal.rejectionReason]);
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The outcome of the review decision just made (the page is reloaded with `?decision=`). */
function decisionMessage(decision: string | undefined, deal: AdminDeal): string | null {
  const live = deal.publiclyVisible ? " It is live on the website." : "";
  switch (decision) {
    case "approve":
      return `Deal approved.${live}`;
    case "verify":
      return `Price verified.${live}`;
    case "reject":
      return "Deal rejected. It will not be published.";
    case "mark_unverified":
      return "Deal marked as unverified. It is hidden from the website until a reviewer verifies it.";
    case "expire":
      return "Deal ended. It no longer shows on the website.";
    default:
      return null;
  }
}

async function DealDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ dealId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(dealId)) notFound();
  const [user, deal] = await Promise.all([getCurrentUser(), getAdminDeal(dealId)]);
  if (!deal) notFound();
  const canWrite = can(user, "deals:write");
  const editable = canWrite && deal.status !== "expired";
  const decision = decisionMessage(Array.isArray(query.decision) ? query.decision[0] : query.decision, deal);
  const [product, retailers, stores, locations, history] = await Promise.all([
    editable ? getAdminProduct(deal.product.id) : Promise.resolve(null),
    editable ? listRetailerOptions() : Promise.resolve([]),
    editable ? listStoreOptions() : Promise.resolve([]),
    editable ? getAdminLocations() : Promise.resolve([]),
    can(user, "audit:read") ? listAuditLogs({ entityType: "deal", entityId: deal.id, pageSize: 10 }) : Promise.resolve(null),
  ]);

  return (
    <div className="grid max-w-4xl gap-8">
      <AdminPageHeader
        title={deal.product.displayName}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <DealStatusBadge status={deal.status} />
            <span>
              {deal.retailer.name} · {dealPlace(deal)} · {dealPrice(deal)}
            </span>
          </span>
        }
        actions={
          <>
            <Button asChild variant="outline">
              <Link href={`/admin/products/${deal.product.id}`}>Product</Link>
            </Button>
            {deal.publiclyVisible && deal.publicPath ? (
              <Button asChild variant="outline">
                <Link href={deal.publicPath}>
                  View on the website <ExternalLinkIcon aria-hidden />
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {query.created ? (
        <Alert>
          <AlertDescription>
            Deal saved.{" "}
            {deal.status === "pending_review" ? "It is waiting for a data reviewer." : deal.publiclyVisible ? "It is live on the website." : ""}
          </AlertDescription>
        </Alert>
      ) : null}
      {decision ? (
        <Alert>
          <AlertDescription>{decision}</AlertDescription>
        </Alert>
      ) : null}
      {deal.status === "active" && !deal.publiclyVisible ? (
        <Alert>
          <AlertDescription>Approved but not on the website: {deal.hiddenReasons.join("; ")}.</AlertDescription>
        </Alert>
      ) : null}
      {deal.status === "stale" ? (
        <Alert>
          <AlertDescription>
            Not re-verified in time, so it no longer shows on the website. Check the source again and verify the price, or end the deal.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
          <CardDescription>The discount and unit price are calculated by DealsHub from the prices entered.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <Summary deal={deal} />
          <DealReviewActions deal={deal} canReview={can(user, "deals:review")} canWrite={canWrite} />
        </CardContent>
      </Card>

      {editable && product ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit</CardTitle>
            <CardDescription>Correct the deal as advertised. Published deals are checked again after a change.</CardDescription>
          </CardHeader>
          <CardContent>
            <DealForm
              deal={deal}
              {...(deal.source.flyer
                ? {
                    flyer: {
                      id: deal.source.flyer.id,
                      title: deal.source.flyer.title,
                      retailerId: deal.retailer.id,
                      scope: deal.scope,
                      storeId: null,
                      cityId: null,
                      regionId: null,
                      startDate: deal.source.flyer.startDate,
                      expiryDate: deal.source.flyer.expiryDate,
                      flyerUrl: deal.source.sourceUrl ?? "",
                      pageCount: 0,
                    },
                  }
                : {})}
              product={{
                id: product.id,
                displayName: product.displayName,
                size: product.size?.display ?? null,
                soldBy: product.soldBy,
                countryCodes: product.countryCodes,
              }}
              retailers={retailers.filter((retailer) => !retailer.archived || retailer.id === deal.retailer.id)}
              stores={stores}
              countries={locations}
              canReview={can(user, "deals:review")}
            />
          </CardContent>
        </Card>
      ) : null}

      <section aria-labelledby="status-history" className="grid gap-3">
        <h2 id="status-history" className="text-lg font-semibold">
          Status history
        </h2>
        <ol className="divide-y rounded-xl border">
          {[...deal.statusHistory].reverse().map((change, index) => (
            <li key={`${change.at}-${index}`} className="grid gap-0.5 px-4 py-3 text-sm sm:grid-cols-[12rem_1fr]">
              <span className="text-muted-foreground">{formatDateTime(change.at)}</span>
              <span>
                <span className="font-medium">{DEAL_STATUS_LABELS[change.status]}</span>
                {change.by ? ` · ${change.by.name}` : " · automatic"}
                {change.note ? <span className="block text-muted-foreground">{change.note}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      </section>

      {history ? (
        <section aria-labelledby="deal-activity" className="grid gap-3">
          <h2 id="deal-activity" className="text-lg font-semibold">
            Activity
          </h2>
          <ActivityList entries={history.items} emptyText="No changes recorded yet." />
        </section>
      ) : null}
    </div>
  );
}
