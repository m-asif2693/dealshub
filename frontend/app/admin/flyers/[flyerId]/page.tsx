import { ExternalLinkIcon, PlusIcon, TriangleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { ActivityList } from "@/components/admin/activity-list";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { FlyerForm } from "@/components/admin/flyer-form";
import { FlyerPageList, FlyerPageUploadForm } from "@/components/admin/flyer-pages";
import { AdminPageHeader } from "@/components/admin/page-header";
import { DealStatusBadge, FlyerStatusBadge, FlyerTimingBadge } from "@/components/admin/status-badges";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { dealPlace, dealPrice } from "@/features/admin/deal-display";
import { flyerPlace } from "@/features/admin/flyer-display";
import { deleteFlyerAction, flyerDecisionAction } from "@/features/admin/flyer-actions";
import { formatDate, formatDateRange, formatDateTime } from "@/lib/format";
import {
  getAdminFlyer,
  getAdminLocations,
  listAdminDeals,
  listAuditLogs,
  listRetailerOptions,
  listSourceOptions,
  listStoreOptions,
} from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { FLYER_STATUS_LABELS } from "@/types/flyers";

export const metadata: Metadata = { title: "Flyer" };

type Props = PageProps<"/admin/flyers/[flyerId]">;

const DECISION_MESSAGES: Record<string, string> = {
  publish: "Flyer published.",
  withdraw: "Flyer withdrawn. It no longer shows on the website; offers already taken from it stay as they are.",
  verify: "Flyer checked against the original.",
};

export default function AdminFlyerPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <FlyerDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[13rem_1fr]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ExternalLink({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 break-all text-primary underline-offset-4 hover:underline">
      {href} <ExternalLinkIcon className="size-3.5 shrink-0" aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

async function FlyerDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ flyerId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(flyerId)) notFound();
  const [user, flyer] = await Promise.all([getCurrentUser(), getAdminFlyer(flyerId)]);
  if (!flyer) notFound();
  const canWrite = can(user, "flyers:write");
  const canAddDeals = can(user, "deals:write") && flyer.status !== "withdrawn";
  const [deals, retailers, stores, locations, sources, history] = await Promise.all([
    listAdminDeals({ flyerId: flyer.id, status: "all", pageSize: 50 }),
    canWrite ? listRetailerOptions() : Promise.resolve([]),
    canWrite ? listStoreOptions() : Promise.resolve([]),
    canWrite ? getAdminLocations() : Promise.resolve([]),
    canWrite ? listSourceOptions() : Promise.resolve([]),
    can(user, "audit:read") ? listAuditLogs({ entityType: "flyer", entityId: flyer.id, pageSize: 10 }) : Promise.resolve(null),
  ]);
  const fields = { flyerId: flyer.id };
  const decision = typeof query.decision === "string" ? DECISION_MESSAGES[query.decision] : undefined;
  const actions = flyer.availableActions;

  return (
    <div className="grid max-w-4xl gap-8">
      <AdminPageHeader
        title={flyer.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <FlyerStatusBadge status={flyer.status} />
            <FlyerTimingBadge timing={flyer.timing} />
            <span>
              {flyer.retailer.name} · {flyerPlace(flyer)} · {formatDateRange(flyer.startDate, flyer.expiryDate)}
            </span>
          </span>
        }
        actions={
          canWrite ? (
            <>
              {actions.includes("publish") ? (
                <ConfirmAction
                  action={flyerDecisionAction}
                  fields={{ ...fields, action: "publish" }}
                  triggerVariant="default"
                  triggerLabel="Publish"
                  title="Publish this flyer?"
                  description="Check its dates, area and link against the original first. It then shows on the flyer pages of the cities it covers."
                  confirmLabel="Publish"
                />
              ) : null}
              {actions.includes("verify") ? (
                <ConfirmAction
                  action={flyerDecisionAction}
                  fields={{ ...fields, action: "verify" }}
                  triggerLabel="Mark checked"
                  title="Checked against the original?"
                  description="Confirms that the flyer's details still match the retailer's original. The time is shown to shoppers as “last checked”."
                  confirmLabel="Mark checked"
                />
              ) : null}
              {actions.includes("withdraw") ? (
                <ConfirmAction
                  action={flyerDecisionAction}
                  fields={{ ...fields, action: "withdraw" }}
                  triggerLabel="Withdraw"
                  title="Withdraw this flyer?"
                  description="It leaves the website at once. Offers already taken from it stay as they are; review them separately if needed."
                  confirmLabel="Withdraw"
                  destructive
                >
                  <div className="grid gap-1.5">
                    <Label htmlFor="withdraw-note">Reason</Label>
                    <Textarea id="withdraw-note" name="note" rows={2} maxLength={500} required />
                  </div>
                </ConfirmAction>
              ) : null}
            </>
          ) : null
        }
      />

      {query.created ? (
        <Alert>
          <AlertDescription>Flyer saved as a draft. Add its pages (where permitted) and the offers taken from it, then publish it.</AlertDescription>
        </Alert>
      ) : null}
      {decision ? (
        <Alert>
          <AlertDescription>{decision}</AlertDescription>
        </Alert>
      ) : null}
      {flyer.hiddenReasons.length > 0 ? (
        <Alert>
          <TriangleAlertIcon aria-hidden />
          <AlertDescription>
            <span className="font-medium">Not on the website:</span> {flyer.hiddenReasons.join("; ")}.
          </AlertDescription>
        </Alert>
      ) : flyer.publicPath ? (
        <p className="text-sm">
          <Link href={flyer.publicPath} className="font-medium text-primary underline-offset-4 hover:underline">
            View on the website
          </Link>
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <Rows
            rows={[
              ["Retailer", <Link key="retailer" href={`/admin/retailers/${flyer.retailer.id}`} className="text-primary underline-offset-4 hover:underline">{flyer.retailer.name}</Link>],
              ["Applies to", flyerPlace(flyer)],
              ["Dates as printed", `${formatDateRange(flyer.startDate, flyer.expiryDate)} (${flyer.timezone})`],
              ["Original flyer", <ExternalLink key="original" href={flyer.flyerUrl} />],
              ["Authorised document", flyer.documentUrl ? <ExternalLink key="document" href={flyer.documentUrl} /> : "None"],
              [
                "Source",
                flyer.source ? (
                  <Link key="source" href={`/admin/sources/${flyer.source.id}`} className="text-primary underline-offset-4 hover:underline">
                    {flyer.source.name}
                  </Link>
                ) : (
                  "None (recorded by staff from the original)"
                ),
              ],
              ["Page images", flyer.viewerAllowed ? "Allowed by the source's approved permission" : "Not permitted"],
              ["After it ends", flyer.historicalAccess ? "Stays listed (the source permits past flyers)" : "Leaves the website"],
              ["Last checked", flyer.lastVerifiedAt ? `${formatDateTime(flyer.lastVerifiedAt)}${flyer.verifiedBy ? ` by ${flyer.verifiedBy.name}` : flyer.source ? " (seen again in the feed)" : ""}` : "Not yet"],
              ...(flyer.externalId
                ? ([
                    [
                      "Collected",
                      <span key="collected">
                        Id at the source: {flyer.externalId}
                        {flyer.syncRunId ? (
                          <>
                            {" · "}
                            <Link href={`/admin/sync-runs/${flyer.syncRunId}`} className="text-primary underline-offset-4 hover:underline">
                              last run
                            </Link>
                          </>
                        ) : null}
                      </span>,
                    ],
                  ] as [string, ReactNode][])
                : []),
              ...(flyer.notes ? ([["Notes", <span key="notes" className="whitespace-pre-line">{flyer.notes}</span>]] as [string, ReactNode][]) : []),
            ]}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pages</CardTitle>
          <CardDescription>
            Flyer images are copyrighted. They are stored and shown only while the flyer&apos;s source has an approved permission that allows
            publishing; otherwise shoppers get the link to the original.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {!flyer.viewerAllowed ? (
            <Alert>
              <TriangleAlertIcon aria-hidden />
              <AlertDescription>{flyer.viewerProblems.join("; ")}.</AlertDescription>
            </Alert>
          ) : null}
          {flyer.pages.length > 0 ? (
            <>
              {!flyer.viewerAllowed ? (
                <p className="text-sm text-muted-foreground">
                  These pages were added while permitted and are no longer shown on the website. Remove them unless the permission is restored.
                </p>
              ) : null}
              <FlyerPageList flyerId={flyer.id} pages={flyer.pages} canWrite={canWrite} />
            </>
          ) : flyer.viewerAllowed ? (
            <p className="text-sm text-muted-foreground">No pages yet.</p>
          ) : null}
          {canWrite && flyer.viewerAllowed ? <FlyerPageUploadForm flyerId={flyer.id} nextNumber={flyer.pages.length + 1} /> : null}
        </CardContent>
      </Card>

      <section aria-labelledby="flyer-offers" className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <h2 id="flyer-offers" className="text-lg font-semibold">
            Offers from this flyer
          </h2>
          {canAddDeals ? (
            <Button asChild size="sm">
              <Link href={`/admin/deals/new?flyerId=${flyer.id}`}>
                <PlusIcon aria-hidden /> Add an offer from this flyer
              </Link>
            </Button>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground">
          Each item of the flyer is entered as a deal for a catalogue product; it keeps the link to this flyer and goes through the same review as
          every deal.
        </p>
        {deals.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No offers taken from this flyer yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Page</TableHead>
                  <TableHead>Where</TableHead>
                  <TableHead>Price</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deals.items.map((deal) => (
                  <TableRow key={deal.id}>
                    <TableCell className="min-w-48 whitespace-normal">
                      <Link href={`/admin/deals/${deal.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                        {deal.product.displayName}
                      </Link>
                    </TableCell>
                    <TableCell className="tabular-nums">{deal.source.flyer?.page ?? "–"}</TableCell>
                    <TableCell className="text-sm whitespace-normal">{dealPlace(deal)}</TableCell>
                    <TableCell className="font-medium tabular-nums">{dealPrice(deal)}</TableCell>
                    <TableCell>
                      <DealStatusBadge status={deal.status} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit</CardTitle>
            <CardDescription>The retailer and the flyer&apos;s web address stay the same.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <FlyerForm flyer={flyer} retailers={retailers} stores={stores} countries={locations} sources={sources} />
            {!flyer.publishedAt ? (
              <div className="border-t pt-4">
                <ConfirmAction
                  action={deleteFlyerAction}
                  fields={fields}
                  triggerLabel="Delete flyer"
                  title={`Delete “${flyer.title}”?`}
                  description="Only flyers that were never published and have no offers can be deleted. Its page images are deleted too."
                  confirmLabel="Delete"
                  destructive
                />
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <section aria-labelledby="flyer-history" className="grid gap-3">
        <h2 id="flyer-history" className="text-lg font-semibold">
          History
        </h2>
        <ol className="grid gap-1 text-sm">
          {flyer.statusHistory.map((change, index) => (
            <li key={`${change.at}-${index}`}>
              <span className="text-muted-foreground">{formatDateTime(change.at)}</span> · {FLYER_STATUS_LABELS[change.status]}
              {change.by ? ` by ${change.by.name}` : ""}
              {change.note ? ` (${change.note})` : ""}
            </li>
          ))}
        </ol>
        {history ? <ActivityList entries={history.items} emptyText="No changes recorded yet." /> : null}
        <p className="text-xs text-muted-foreground">Recorded {formatDate(flyer.createdAt)}.</p>
      </section>
    </div>
  );
}
