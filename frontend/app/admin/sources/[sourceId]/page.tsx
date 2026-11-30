import { ExternalLinkIcon, TriangleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { ActivityList } from "@/components/admin/activity-list";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PermissionForm } from "@/components/admin/permission-form";
import { SourceForm } from "@/components/admin/source-form";
import { PermissionBadge, SyncRunStatusBadge } from "@/components/admin/status-badges";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { deleteSourceAction, disableSourceAction, enableSourceAction, runSourceAction } from "@/features/admin/source-actions";
import { formatDate, formatDateTime } from "@/lib/format";
import { getAdminSource, getSourceOptions, listAuditLogs, listRetailerOptions, listSyncRuns } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { type AdminSource, COLLECTION_METHOD_LABELS } from "@/types/sources";

export const metadata: Metadata = { title: "Source" };

type Props = PageProps<"/admin/sources/[sourceId]">;

const DONE_MESSAGES: Record<string, string> = {
  enabled: "Source enabled. It is collected on its schedule and when staff start a run.",
  disabled: "Source disabled. Any queued or running collection was stopped.",
};

const DECISION_MESSAGES: Record<string, string> = {
  approved: "Permission approved.",
  denied: "Permission denied. The source cannot be collected.",
  revoked: "Permission revoked. Collection stopped and the source was disabled.",
};

export default function AdminSourcePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <SourceDetails params={params} searchParams={searchParams} />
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

function yesNo(value: boolean): string {
  return value ? "Yes" : "No";
}

function permissionRows(source: AdminSource): [string, ReactNode][] {
  const permission = source.permission;
  return [
    ["Status", <PermissionBadge key="status" status={permission.status} />],
    ["Automated collection allowed", yesNo(permission.automatedCollectionAllowed)],
    ["Publishing allowed", yesNo(permission.redistributionAllowed)],
    ["Past flyers stay listed", yesNo(permission.historicalAccessAllowed)],
    ["Access restrictions", permission.accessRestrictions ? "Yes: never collected from the website" : "None recorded"],
    [
      "Terms or agreement",
      permission.termsUrl ? (
        <a key="terms" href={permission.termsUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 break-all text-primary underline-offset-4 hover:underline">
          {permission.termsUrl} <ExternalLinkIcon className="size-3.5 shrink-0" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : (
        "Not recorded"
      ),
    ],
    ["Terms reviewed on", permission.termsReviewedAt ?? "Not yet"],
    ...(source.collectionMethod === "permitted_scraping" ? ([["robots.txt reviewed on", permission.robotsTxtReviewedAt ?? "Not yet"]] as [string, ReactNode][]) : []),
    ["Evidence", permission.evidence ? <span key="evidence" className="whitespace-pre-line">{permission.evidence}</span> : "None"],
    ["Decided", permission.decidedAt ? `${formatDateTime(permission.decidedAt)}${permission.decidedBy ? ` by ${permission.decidedBy.name}` : ""}` : "Not yet"],
    ...(permission.notes ? ([["Notes", permission.notes]] as [string, ReactNode][]) : []),
  ];
}

async function SourceDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ sourceId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(sourceId)) notFound();
  const [user, source] = await Promise.all([getCurrentUser(), getAdminSource(sourceId)]);
  if (!source) notFound();
  const canWrite = can(user, "sources:write");
  const canApprove = can(user, "sources:approve");
  const [runs, options, retailers, history] = await Promise.all([
    listSyncRuns({ sourceId: source.id, pageSize: 10 }),
    canWrite ? getSourceOptions() : Promise.resolve(null),
    canWrite ? listRetailerOptions() : Promise.resolve([]),
    can(user, "audit:read") ? listAuditLogs({ entityType: "source", entityId: source.id, pageSize: 10 }) : Promise.resolve(null),
  ]);
  const fields = { sourceId: source.id };
  const done = typeof query.done === "string" ? DONE_MESSAGES[query.done] : undefined;
  const decision = typeof query.decision === "string" ? DECISION_MESSAGES[query.decision] : undefined;

  return (
    <div className="grid max-w-4xl gap-8">
      <AdminPageHeader
        title={source.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <PermissionBadge status={source.permission.status} />
            {source.enabled ? <Badge>Enabled</Badge> : <Badge variant="outline">Disabled</Badge>}
            <span>
              {source.retailer?.name ?? "Unknown retailer"} · {COLLECTION_METHOD_LABELS[source.collectionMethod]}
            </span>
          </span>
        }
        actions={
          canWrite ? (
            <>
              {source.enabled ? (
                <ConfirmAction
                  action={runSourceAction}
                  fields={fields}
                  triggerVariant="default"
                  triggerLabel="Collect now"
                  title="Collect this source now?"
                  description="A run is queued for the collectors. Collected offers go to review unless this source may publish without it."
                  confirmLabel="Collect now"
                />
              ) : null}
              {source.enabled ? (
                <ConfirmAction
                  action={disableSourceAction}
                  fields={fields}
                  triggerLabel="Disable"
                  title="Disable this source?"
                  description="It is no longer collected; a queued or running collection stops. Its offers stay as they are."
                  confirmLabel="Disable"
                  destructive
                />
              ) : (
                <ConfirmAction
                  action={enableSourceAction}
                  fields={fields}
                  triggerLabel="Enable"
                  title="Enable this source?"
                  description="It will be collected on its schedule and whenever staff start a run, within its permission."
                  confirmLabel="Enable"
                />
              )}
            </>
          ) : null
        }
      />

      {query.created ? (
        <Alert>
          <AlertDescription>Source saved. A super admin now reviews its permission before it can be enabled.</AlertDescription>
        </Alert>
      ) : null}
      {decision ? (
        <Alert>
          <AlertDescription>{decision}</AlertDescription>
        </Alert>
      ) : null}
      {done ? (
        <Alert>
          <AlertDescription>{done}</AlertDescription>
        </Alert>
      ) : null}
      {!source.enabled && source.enableProblems.length > 0 ? (
        <Alert>
          <TriangleAlertIcon aria-hidden />
          <AlertDescription>
            <span className="font-medium">Not collectable yet:</span> {source.enableProblems.join("; ")}.
          </AlertDescription>
        </Alert>
      ) : null}
      {source.enabled && source.consecutiveFailures > 0 ? (
        <Alert variant="destructive">
          <AlertDescription>
            The last {source.consecutiveFailures === 1 ? "collection" : `${source.consecutiveFailures} collections`} failed: {source.lastError}
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Permission record</CardTitle>
          <CardDescription>Why DealsHub may collect and publish this source&apos;s data. Only super admins decide it.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <Rows rows={permissionRows(source)} />
          {canApprove ? (
            <details className="rounded-lg border p-4" open={source.permission.status === "pending"}>
              <summary className="cursor-pointer font-medium">Record a decision</summary>
              <div className="mt-4">
                <PermissionForm source={source} />
              </div>
            </details>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Collection</CardTitle>
        </CardHeader>
        <CardContent>
          <Rows
            rows={[
              ["Collector", source.adapterLabel ?? "None yet"],
              ["Address", source.endpointUrl ?? "Not set"],
              ["Requests per minute", String(source.requestsPerMinute)],
              ["Schedule", source.schedule ? `${source.schedule.cron} (${source.schedule.timezone})` : "Only when started by staff"],
              ["Next scheduled run", source.nextRunAt ? formatDateTime(source.nextRunAt) : source.enabled && source.schedule ? "Not scheduled yet (the worker applies schedules within 10 minutes)" : "None"],
              ["Offers stay current for", `${source.staleAfterHours} hours after they were last seen`],
              ["Publishes without review", source.publishWithoutReview ? "Yes, when the product match is certain (large discounts are always reviewed)" : "No: a reviewer approves each offer"],
              ["Current run", source.activeRun ? `${source.activeRun.status === "queued" ? "Queued" : "Running"} since ${formatDateTime(source.activeRun.startedAt ?? source.activeRun.queuedAt)}` : "None"],
              ["Last success", source.lastSuccessAt ? formatDateTime(source.lastSuccessAt) : "Never"],
              ["Last failure", source.lastFailureAt ? `${formatDateTime(source.lastFailureAt)}${source.lastError ? `: ${source.lastError}` : ""}` : "Never"],
              ...(source.notes ? ([["Notes", source.notes]] as [string, ReactNode][]) : []),
            ]}
          />
        </CardContent>
      </Card>

      <section aria-labelledby="source-runs" className="grid gap-3">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="source-runs" className="text-lg font-semibold">
            Recent runs
          </h2>
          <Link href={`/admin/sync-runs?sourceId=${source.id}`} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            All runs
          </Link>
        </div>
        {runs.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">This source has not been collected yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Queued</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Read</TableHead>
                  <TableHead className="text-right">New</TableHead>
                  <TableHead className="text-right">To match</TableHead>
                  <TableHead className="text-right">Refused</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.items.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell>
                      <Link href={`/admin/sync-runs/${run.id}`} className="text-primary underline-offset-4 hover:underline">
                        {formatDateTime(run.queuedAt)}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <SyncRunStatusBadge status={run.status} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{run.counts.fetched}</TableCell>
                    <TableCell className="text-right tabular-nums">{run.counts.created}</TableCell>
                    <TableCell className="text-right tabular-nums">{run.counts.held}</TableCell>
                    <TableCell className="text-right tabular-nums">{run.counts.rejected + run.counts.rejectedByCollector}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {canWrite && options ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit</CardTitle>
            <CardDescription>Changing the collection method or address sends the permission back to review.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            <SourceForm source={source} options={options} retailers={retailers} canApprove={canApprove} />
            <div className="border-t pt-4">
              <ConfirmAction
                action={deleteSourceAction}
                fields={fields}
                triggerLabel="Delete source"
                title={`Delete ${source.name}?`}
                description="Only sources that were never collected can be deleted; the others are disabled to keep their history."
                confirmLabel="Delete"
                destructive
              />
            </div>
          </CardContent>
        </Card>
      ) : null}

      {history ? (
        <section aria-labelledby="source-activity" className="grid gap-3">
          <h2 id="source-activity" className="text-lg font-semibold">
            Activity
          </h2>
          <ActivityList entries={history.items} emptyText="No changes recorded yet." />
          <p className="text-xs text-muted-foreground">Recorded {formatDate(source.createdAt)}.</p>
        </section>
      ) : null}
    </div>
  );
}
