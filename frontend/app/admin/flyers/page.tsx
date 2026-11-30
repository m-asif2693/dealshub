import { NewspaperIcon, PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { FlyerStatusBadge, FlyerTimingBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { flyerDealSummary, flyerPlace } from "@/features/admin/flyer-display";
import { formatDateRange } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listAdminFlyers, listRetailerOptions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { FLYER_STATUS_LABELS, FLYER_TIMING_LABELS, type FlyerStatus, type FlyerTiming } from "@/types/flyers";

export const metadata: Metadata = { title: "Flyers" };

type SearchParams = PageProps<"/admin/flyers">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const TABS: (FlyerStatus | "all")[] = ["all", "draft", "published", "withdrawn"];
const TIMINGS: FlyerTiming[] = ["current", "upcoming", "expired"];
const OBJECT_ID = /^[a-f\d]{24}$/i;

export default function AdminFlyersPage({ searchParams }: PageProps<"/admin/flyers">) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <FlyersList searchParams={searchParams} />
    </Suspense>
  );
}

async function FlyersList({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = one(params.q)?.trim().slice(0, 100) || undefined;
  const status = TABS.find((tab) => tab === one(params.status)) ?? "all";
  const timing = TIMINGS.find((value) => value === one(params.timing));
  const retailerParam = one(params.retailerId);
  const retailerId = retailerParam && OBJECT_ID.test(retailerParam) ? retailerParam : undefined;
  const page = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);

  const [user, retailers, result] = await Promise.all([
    getCurrentUser(),
    listRetailerOptions(),
    listAdminFlyers({ status, timing, q, retailerId, page, pageSize: 25 }),
  ]);
  const total = Object.values(result.counts).reduce((sum, count) => sum + count, 0);
  const tabHref = (tab: FlyerStatus | "all") => {
    const query = new URLSearchParams();
    if (tab !== "all") query.set("status", tab);
    if (timing) query.set("timing", timing);
    if (q) query.set("q", q);
    if (retailerId) query.set("retailerId", retailerId);
    const text = query.toString();
    return text ? `/admin/flyers?${text}` : "/admin/flyers";
  };

  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Flyers"
        description="Retailers' weekly flyers: their dates, where they apply and the link to the original. Page images are stored only when the flyer's source permits it."
        actions={
          can(user, "flyers:write") ? (
            <Button asChild>
              <Link href="/admin/flyers/new">
                <PlusIcon aria-hidden /> Add flyer
              </Link>
            </Button>
          ) : null
        }
      />
      {params.deleted ? (
        <Alert>
          <AlertDescription>The flyer was deleted.</AlertDescription>
        </Alert>
      ) : null}

      <nav aria-label="Flyer status" className="flex flex-wrap gap-2">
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
              {tab === "all" ? "All" : FLYER_STATUS_LABELS[tab]} <span className="tabular-nums text-muted-foreground">({count})</span>
            </Link>
          );
        })}
      </nav>

      <form method="get" className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_12rem_14rem_auto] sm:items-end" role="search">
        {status !== "all" ? <input type="hidden" name="status" value={status} /> : null}
        <label className="grid gap-1.5 text-sm font-medium">
          Title
          <Input name="q" defaultValue={q ?? ""} maxLength={100} />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Dates
          <NativeSelect name="timing" defaultValue={timing ?? ""} className="w-full">
            <NativeSelectOption value="">Any dates</NativeSelectOption>
            {TIMINGS.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {FLYER_TIMING_LABELS[value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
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
          icon={NewspaperIcon}
          title={total === 0 ? "No flyers recorded yet" : "No flyers match"}
          description={
            total === 0
              ? "Record a retailer's flyer with its dates and the link to the original. Flyers from approved feeds arrive here as drafts."
              : "Try a different status or filter."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Flyer</TableHead>
                <TableHead>Where</TableHead>
                <TableHead>Dates</TableHead>
                <TableHead>Pages</TableHead>
                <TableHead>Offers</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((flyer) => (
                <TableRow key={flyer.id}>
                  <TableCell className="min-w-48 whitespace-normal">
                    <Link href={`/admin/flyers/${flyer.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {flyer.title}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{flyer.source ? `From ${flyer.source.name}` : "No source"}</span>
                  </TableCell>
                  <TableCell className="min-w-40 whitespace-normal">
                    <span className="block font-medium">{flyer.retailer.name}</span>
                    <span className="text-xs text-muted-foreground">{flyerPlace(flyer)}</span>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    <span className="block">{formatDateRange(flyer.startDate, flyer.expiryDate)}</span>
                    <FlyerTimingBadge timing={flyer.timing} />
                  </TableCell>
                  <TableCell className="text-sm">{flyer.viewerAllowed ? flyer.pages.length : <span className="text-muted-foreground">Not permitted</span>}</TableCell>
                  <TableCell className="text-sm whitespace-normal">{flyerDealSummary(flyer.dealCounts)}</TableCell>
                  <TableCell>
                    <FlyerStatusBadge status={flyer.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks meta={result.meta} basePath="/admin/flyers" query={{ status: status === "all" ? undefined : status, timing, q, retailerId }} />
    </div>
  );
}
