import { PlusIcon, TagsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { DealStatusBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dealDates, dealPlace, dealPrice, dealSaving } from "@/features/admin/deal-display";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listAdminDeals, listRetailerOptions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { DEAL_STATUS_LABELS, type DealStatus, PROMOTION_LABELS } from "@/types/deals";

export const metadata: Metadata = { title: "Deals" };

type SearchParams = PageProps<"/admin/deals">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Tabs in working order: the review queue first. */
const TABS: (DealStatus | "all")[] = ["pending_review", "active", "stale", "unverified", "expired", "rejected", "all"];
const OBJECT_ID = /^[a-f\d]{24}$/i;

export default function AdminDealsPage({ searchParams }: PageProps<"/admin/deals">) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <DealsList searchParams={searchParams} />
    </Suspense>
  );
}

async function DealsList({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = one(params.q)?.trim().slice(0, 100) || undefined;
  const statusParam = one(params.status);
  const status = TABS.find((tab) => tab === statusParam) ?? "pending_review";
  const retailerParam = one(params.retailerId);
  const retailerId = retailerParam && OBJECT_ID.test(retailerParam) ? retailerParam : undefined;
  const productParam = one(params.productId);
  const productId = productParam && OBJECT_ID.test(productParam) ? productParam : undefined;
  const page = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);

  const [user, retailers, result] = await Promise.all([
    getCurrentUser(),
    listRetailerOptions(),
    listAdminDeals({ status, q, retailerId, productId, page, pageSize: 25 }),
  ]);
  const total = Object.values(result.counts).reduce((sum, count) => sum + count, 0);
  const tabHref = (tab: DealStatus | "all") => {
    const query = new URLSearchParams();
    if (tab !== "pending_review") query.set("status", tab);
    if (q) query.set("q", q);
    if (retailerId) query.set("retailerId", retailerId);
    if (productId) query.set("productId", productId);
    const text = query.toString();
    return text ? `/admin/deals?${text}` : "/admin/deals";
  };

  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Deals"
        description="Offers entered by staff with their source. Each one is checked by a data reviewer before it is published, and stays live only while it is re-verified."
        actions={
          can(user, "deals:write") ? (
            <Button asChild>
              <Link href={productId ? `/admin/deals/new?productId=${productId}` : "/admin/deals/new"}>
                <PlusIcon aria-hidden /> Add deal
              </Link>
            </Button>
          ) : null
        }
      />
      {params.deleted ? (
        <Alert>
          <AlertDescription>The deal was deleted.</AlertDescription>
        </Alert>
      ) : null}
      {productId ? (
        <Alert>
          <AlertDescription>
            Showing the deals of one product.{" "}
            <Link href="/admin/deals?status=all" className="font-medium text-primary underline-offset-4 hover:underline">
              Show all deals
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}

      <nav aria-label="Deal status" className="flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const count = tab === "all" ? total : result.counts[tab];
          const current = tab === status;
          return (
            <Link
              key={tab}
              href={tabHref(tab)}
              aria-current={current ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                current ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted",
              )}
            >
              {tab === "all" ? "All" : DEAL_STATUS_LABELS[tab]} <span className="tabular-nums text-muted-foreground">({count})</span>
            </Link>
          );
        })}
      </nav>

      <form method="get" className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_16rem_auto] sm:items-end" role="search">
        {status !== "pending_review" ? <input type="hidden" name="status" value={status} /> : null}
        {productId ? <input type="hidden" name="productId" value={productId} /> : null}
        <label className="grid gap-1.5 text-sm font-medium">
          Product name or brand
          <Input name="q" defaultValue={q ?? ""} maxLength={100} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Retailer
          <NativeSelect name="retailerId" defaultValue={retailerId ?? ""} className="w-full">
            <NativeSelectOption value="">All retailers</NativeSelectOption>
            {retailers.map((retailer) => (
              <NativeSelectOption key={retailer.id} value={retailer.id}>
                {retailer.name}
                {retailer.archived ? " (archived)" : ""}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </label>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          icon={TagsIcon}
          title={status === "pending_review" ? "Nothing waiting for review" : "No deals match"}
          description={
            status === "pending_review" ? "New deals entered by staff appear here until a data reviewer approves or rejects them." : "Try a different status or filter."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Where</TableHead>
                <TableHead>Price</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((deal) => (
                <TableRow key={deal.id}>
                  <TableCell className="min-w-48 whitespace-normal">
                    <Link href={`/admin/deals/${deal.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {deal.product.displayName}
                    </Link>
                    <span className="block text-xs text-muted-foreground">
                      {[deal.product.size, PROMOTION_LABELS[deal.promotionType], deal.title].filter(Boolean).join(" · ")}
                    </span>
                  </TableCell>
                  <TableCell className="min-w-40 whitespace-normal">
                    <span className="block font-medium">{deal.retailer.name}</span>
                    <span className="text-xs text-muted-foreground">{dealPlace(deal)}</span>
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    <span className="block font-medium tabular-nums">{dealPrice(deal)}</span>
                    {dealSaving(deal) ? <span className="text-xs text-muted-foreground">{dealSaving(deal)}</span> : null}
                  </TableCell>
                  <TableCell className="text-sm">{dealDates(deal)}</TableCell>
                  <TableCell>
                    <DealStatusBadge status={deal.status} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatDateTime(deal.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks
        meta={result.meta}
        basePath="/admin/deals"
        query={{ status: status === "pending_review" ? undefined : status, q, retailerId, productId }}
      />
    </div>
  );
}
