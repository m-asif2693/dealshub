import { DatabaseZapIcon, FolderTreeIcon, GitCompareIcon, ListChecksIcon, NewspaperIcon, PackageIcon, PlusIcon, StoreIcon, TagsIcon, WarehouseIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ActivityList } from "@/components/admin/activity-list";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getAdminOverview } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Dashboard" };

export default function AdminDashboardPage() {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <Dashboard />
    </Suspense>
  );
}

function CountCard({
  title,
  href,
  icon: Icon,
  total,
  detail,
  linkLabel = "Manage",
}: {
  title: string;
  href: string;
  icon: typeof StoreIcon;
  total: number;
  detail: string;
  linkLabel?: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <Icon className="size-4" aria-hidden /> {title}
        </CardDescription>
        <CardTitle className="text-3xl font-semibold tabular-nums">{total}</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-4 text-sm text-muted-foreground">
        <span>{detail}</span>
        <Link href={href} className="font-medium text-primary underline-offset-4 hover:underline">
          {linkLabel}
        </Link>
      </CardContent>
    </Card>
  );
}

async function Dashboard() {
  const [user, overview] = await Promise.all([getCurrentUser(), getAdminOverview()]);
  const canWrite = can(user, "retailers:write");

  return (
    <div className="grid gap-8">
      <AdminPageHeader
        title={`Welcome, ${user?.name ?? "admin"}`}
        description="Live counts from the database. Analytics for users, sources and jobs arrive with those features."
        actions={
          <>
            {canWrite ? (
              <>
                <Button asChild variant="outline">
                  <Link href="/admin/retailers/new">
                    <PlusIcon aria-hidden /> Add retailer
                  </Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/admin/stores/new">
                    <PlusIcon aria-hidden /> Add store
                  </Link>
                </Button>
              </>
            ) : null}
            {can(user, "products:write") ? (
              <Button asChild variant="outline">
                <Link href="/admin/products/new">
                  <PlusIcon aria-hidden /> Add product
                </Link>
              </Button>
            ) : null}
            {can(user, "deals:write") ? (
              <Button asChild>
                <Link href="/admin/deals/new">
                  <PlusIcon aria-hidden /> Add deal
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <CountCard
          title="Deals waiting for review"
          href="/admin/deals"
          icon={TagsIcon}
          total={overview.deals.pending_review}
          detail={`${overview.deals.active} active · ${overview.deals.stale} stale · ${overview.deals.unverified} unverified`}
          linkLabel="Review"
        />
        <CountCard
          title="Flyers on the website now"
          href="/admin/flyers"
          icon={NewspaperIcon}
          total={overview.flyers.current}
          detail={`${overview.flyers.published} published · ${overview.flyers.draft} draft${overview.flyers.draft === 1 ? "" : "s"} · ${overview.flyers.withdrawn} withdrawn`}
        />
        <CountCard
          title="Retailers"
          href="/admin/retailers"
          icon={WarehouseIcon}
          total={overview.retailers.total}
          detail={`${overview.retailers.enabled} on the website · ${overview.retailers.archived} archived`}
        />
        <CountCard
          title="Stores"
          href="/admin/stores"
          icon={StoreIcon}
          total={overview.stores.total}
          detail={`${overview.stores.enabled} on the website · ${overview.stores.archived} archived`}
        />
        <CountCard
          title="Categories"
          href="/admin/categories"
          icon={FolderTreeIcon}
          total={overview.categories.total}
          detail={`${overview.categories.topLevel} top-level · ${overview.categories.enabled} enabled`}
        />
        <CountCard
          title="Products"
          href="/admin/products"
          icon={PackageIcon}
          total={overview.products.total}
          detail={`${overview.products.enabled} on the website · ${overview.products.archived} archived · ${overview.products.merged} merged`}
        />
        <CountCard
          title="Possible duplicates"
          href="/admin/matching"
          icon={GitCompareIcon}
          total={overview.matchReviews.pending}
          detail={overview.matchReviews.pending === 0 ? "Nothing waiting for review" : "Waiting for a reviewer"}
          linkLabel="Review"
        />
        <CountCard
          title="Collected listings to match"
          href="/admin/matching/listings"
          icon={ListChecksIcon}
          total={overview.listingReviews.pending}
          detail={overview.listingReviews.pending === 0 ? "Nothing waiting" : "Their offers wait for a reviewer"}
          linkLabel="Match"
        />
        <CountCard
          title="Data sources"
          href="/admin/sources"
          icon={DatabaseZapIcon}
          total={overview.sources.total}
          detail={`${overview.sources.enabled} collected · ${overview.sources.awaitingDecision} awaiting a permission decision${overview.sources.failing > 0 ? ` · ${overview.sources.failing} failing` : ""}`}
        />
      </div>
      {overview.recentActivity ? (
        <section aria-labelledby="recent-activity" className="grid gap-3">
          <h2 id="recent-activity" className="text-lg font-semibold">
            Recent activity
          </h2>
          <ActivityList entries={overview.recentActivity} />
        </section>
      ) : null}
    </div>
  );
}
