import { ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityList } from "@/components/admin/activity-list";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { AdminPageHeader } from "@/components/admin/page-header";
import { HoursBadge, VisibilityBadge } from "@/components/admin/status-badges";
import { StoreForm } from "@/components/admin/store-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { archiveStoreAction, restoreStoreAction } from "@/features/admin/store-actions";
import { getAdminLocations, getAdminStore, listAuditLogs, listRetailerOptions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import type { AdminStore } from "@/types/admin";

export const metadata: Metadata = { title: "Store" };

type Props = PageProps<"/admin/stores/[storeId]">;

export default function AdminStorePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <StoreDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** Why a store is not on the website, in order of what to fix first. */
function hiddenReasons(store: AdminStore): string[] {
  const reasons: string[] = [];
  if (store.archived) reasons.push("the store is archived");
  else if (!store.enabled) reasons.push("the store is disabled");
  if (store.retailer.archived) reasons.push(`${store.retailer.name} is archived`);
  else if (!store.retailer.enabled) reasons.push(`${store.retailer.name} is disabled`);
  if (!store.city.enabled) reasons.push(`${store.city.name} is not live yet`);
  return reasons;
}

async function StoreDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ storeId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(storeId)) notFound();

  const [user, store, retailers, locations] = await Promise.all([
    getCurrentUser(),
    getAdminStore(storeId),
    listRetailerOptions(),
    getAdminLocations(),
  ]);
  if (!store) notFound();
  const canWrite = can(user, "stores:write");
  const history = can(user, "audit:read") ? await listAuditLogs({ entityType: "store", entityId: store.id, pageSize: 10 }) : null;
  const reasons = hiddenReasons(store);

  return (
    <div className="grid max-w-4xl gap-8">
      <AdminPageHeader
        title={store.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <VisibilityBadge enabled={store.enabled} archived={store.archived} />
            <span>Hours:</span>
            <HoursBadge hours={store.hours} />
            <span>
              <Link href={`/admin/retailers/${store.retailer.id}`} className="text-primary underline-offset-4 hover:underline">
                {store.retailer.name}
              </Link>{" "}
              · {store.city.name}, {store.region.code}
            </span>
          </span>
        }
        actions={
          store.publiclyVisible ? (
            <Button asChild variant="outline">
              <Link href={store.publicPath}>
                View on the website <ExternalLinkIcon aria-hidden />
              </Link>
            </Button>
          ) : null
        }
      />
      {query.created ? (
        <Alert>
          <AlertDescription>Store created.</AlertDescription>
        </Alert>
      ) : null}
      {!store.publiclyVisible ? (
        <Alert>
          <AlertDescription>
            <Badge variant="outline" className="mr-2">
              Hidden
            </Badge>
            Not shown on the website because {reasons.join(", ")}.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <StoreForm store={store} retailers={retailers} locations={locations} />
          ) : (
            <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">Address</dt>
              <dd>
                {store.address.line1}
                {store.address.line2 ? `, ${store.address.line2}` : ""}, {store.city.name}, {store.region.code} {store.address.postalCode}
              </dd>
              <dt className="text-muted-foreground">Phone</dt>
              <dd>{store.phone ?? "—"}</dd>
              <dt className="text-muted-foreground">Time zone</dt>
              <dd>{store.timezone}</dd>
            </dl>
          )}
        </CardContent>
      </Card>

      {canWrite ? (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle>Archive</CardTitle>
            <CardDescription>Archive a store that closed permanently or was added by mistake. Its history is kept.</CardDescription>
          </CardHeader>
          <CardContent>
            {store.archived ? (
              <ConfirmAction
                action={restoreStoreAction}
                fields={{ storeId: store.id }}
                triggerLabel="Restore store"
                title={`Restore ${store.name}?`}
                description="It comes back disabled. Enable it in the details above to show it on the website."
                confirmLabel="Restore"
              />
            ) : (
              <ConfirmAction
                action={archiveStoreAction}
                fields={{ storeId: store.id }}
                triggerLabel="Archive store"
                title={`Archive ${store.name}?`}
                description="It will be hidden from the website immediately. You can restore it later."
                confirmLabel="Archive"
                destructive
              />
            )}
          </CardContent>
        </Card>
      ) : null}

      {history ? (
        <section aria-labelledby="store-history" className="grid gap-3">
          <h2 id="store-history" className="text-lg font-semibold">
            History
          </h2>
          <ActivityList entries={history.items} />
        </section>
      ) : null}
    </div>
  );
}
