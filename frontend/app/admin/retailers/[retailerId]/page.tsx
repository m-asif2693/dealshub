import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityList } from "@/components/admin/activity-list";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { AdminPageHeader } from "@/components/admin/page-header";
import { RetailerForm } from "@/components/admin/retailer-form";
import { RetailerLogoForm } from "@/components/admin/retailer-logo-form";
import { IntegrationStatusBadge, VisibilityBadge } from "@/components/admin/status-badges";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  archiveRetailerAction,
  deleteRetailerAction,
  removeRetailerLogoAction,
  restoreRetailerAction,
} from "@/features/admin/retailer-actions";
import { formatBytes, formatDateTime } from "@/lib/format";
import { getAdminLocations, getAdminRetailer, listAuditLogs } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { LOGO_PERMISSION_LABELS } from "@/types/admin";

export const metadata: Metadata = { title: "Retailer" };

type Props = PageProps<"/admin/retailers/[retailerId]">;

export default function AdminRetailerPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <RetailerDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function RetailerDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ retailerId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(retailerId)) notFound();

  const [user, retailer, locations] = await Promise.all([getCurrentUser(), getAdminRetailer(retailerId), getAdminLocations()]);
  if (!retailer) notFound();
  const canWrite = can(user, "retailers:write");
  const history = can(user, "audit:read") ? await listAuditLogs({ entityType: "retailer", entityId: retailer.id, pageSize: 10 }) : null;
  const fields = { retailerId: retailer.id };

  return (
    <div className="grid max-w-4xl gap-8">
      <AdminPageHeader
        title={retailer.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <VisibilityBadge enabled={retailer.enabled} archived={retailer.archived} />
            <IntegrationStatusBadge status={retailer.integrationStatus} />
            <span>
              {retailer.country.name} · prices in {retailer.currencyCode}
            </span>
          </span>
        }
      />
      {query.created ? (
        <Alert>
          <AlertDescription>
            Retailer created. {retailer.enabled ? "" : "It stays hidden from the website until you enable it."} Next, add its stores.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <RetailerForm retailer={retailer} countries={locations.map(({ code, name, enabled }) => ({ code, name, enabled }))} />
          ) : (
            <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">Website</dt>
              <dd>{retailer.websiteUrl ?? "—"}</dd>
              <dt className="text-muted-foreground">Weekly flyer</dt>
              <dd>{retailer.officialFlyerUrl ?? "—"}</dd>
              <dt className="text-muted-foreground">Integration notes</dt>
              <dd className="whitespace-pre-line">{retailer.integrationNotes ?? "—"}</dd>
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Logo</CardTitle>
          <CardDescription>
            Logos are trademarks. Without a logo, the website shows the retailer&apos;s name instead.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {retailer.logo ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              {/* Already re-encoded and resized by the API; served from our own storage. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={retailer.logo.url}
                alt={`${retailer.name} logo`}
                width={retailer.logo.width}
                height={retailer.logo.height}
                className="h-20 w-auto max-w-48 rounded-lg border bg-white object-contain p-2"
              />
              <div className="grid gap-1 text-sm">
                <p>{LOGO_PERMISSION_LABELS[retailer.logo.permissionBasis]}</p>
                {retailer.logo.permissionNotes ? <p className="text-muted-foreground">{retailer.logo.permissionNotes}</p> : null}
                <p className="text-xs text-muted-foreground">
                  {retailer.logo.width} × {retailer.logo.height} px · {formatBytes(retailer.logo.bytes)} · uploaded{" "}
                  {formatDateTime(retailer.logo.uploadedAt)}
                </p>
                {canWrite ? (
                  <div className="mt-2">
                    <ConfirmAction
                      action={removeRetailerLogoAction}
                      fields={fields}
                      triggerLabel="Remove logo"
                      title="Remove this logo?"
                      description="The website will show the retailer's name instead. The file is deleted."
                      confirmLabel="Remove logo"
                      destructive
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No logo uploaded.</p>
          )}
          {canWrite ? <RetailerLogoForm retailerId={retailer.id} hasLogo={!!retailer.logo} /> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Stores</CardTitle>
          <CardDescription>
            {retailer.storeCount === 0
              ? "This retailer has no stores yet."
              : `${retailer.storeCount} store${retailer.storeCount === 1 ? "" : "s"}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {retailer.storeCount > 0 ? (
            <Button asChild variant="outline">
              <Link href={`/admin/stores?retailerId=${retailer.id}&status=all`}>View stores</Link>
            </Button>
          ) : null}
          {canWrite && !retailer.archived ? (
            <Button asChild>
              <Link href={`/admin/stores/new?retailerId=${retailer.id}`}>
                <PlusIcon aria-hidden /> Add store
              </Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Data sources</CardTitle>
          <CardDescription>Official APIs or feeds this retailer&apos;s offers may be collected from, each with its permission record.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={`/admin/sources?retailerId=${retailer.id}`}>View sources</Link>
          </Button>
          {can(user, "sources:write") && !retailer.archived ? (
            <Button asChild variant="outline">
              <Link href={`/admin/sources/new?retailerId=${retailer.id}`}>
                <PlusIcon aria-hidden /> Add source
              </Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>

      {canWrite ? (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle>Archive or delete</CardTitle>
            <CardDescription>
              Archiving hides the retailer and all its stores from the website and keeps their history. Deleting is only
              possible for retailers that never had stores.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-start gap-3">
            {retailer.archived ? (
              <ConfirmAction
                action={restoreRetailerAction}
                fields={fields}
                triggerLabel="Restore retailer"
                title={`Restore ${retailer.name}?`}
                description="It comes back disabled. Enable it in the details above to show it on the website."
                confirmLabel="Restore"
              />
            ) : (
              <ConfirmAction
                action={archiveRetailerAction}
                fields={fields}
                triggerLabel="Archive retailer"
                title={`Archive ${retailer.name}?`}
                description={`It and its ${retailer.storeCount} store${retailer.storeCount === 1 ? "" : "s"} will be hidden from the website. You can restore it later.`}
                confirmLabel="Archive"
                destructive
              />
            )}
            {retailer.storeCount === 0 ? (
              <ConfirmAction
                action={deleteRetailerAction}
                fields={fields}
                triggerLabel="Delete permanently"
                title={`Delete ${retailer.name} permanently?`}
                description="This cannot be undone. The deletion is recorded in the audit log."
                confirmLabel="Delete"
                destructive
              />
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {history ? (
        <section aria-labelledby="retailer-history" className="grid gap-3">
          <h2 id="retailer-history" className="text-lg font-semibold">
            History
          </h2>
          <ActivityList entries={history.items} />
        </section>
      ) : null}
    </div>
  );
}
