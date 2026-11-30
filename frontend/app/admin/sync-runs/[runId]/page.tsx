import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { SyncRunStatusBadge } from "@/components/admin/status-badges";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { getSyncRun, listIngestionRejections } from "@/services/server/admin-service";

export const metadata: Metadata = { title: "Collection run" };

type Props = PageProps<"/admin/sync-runs/[runId]">;

export default function SyncRunPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <Run params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Run({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ runId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(runId)) notFound();
  const page = Math.max(1, Number.parseInt((Array.isArray(query.page) ? query.page[0] : query.page) ?? "1", 10) || 1);
  const [run, rejections] = await Promise.all([getSyncRun(runId), listIngestionRejections({ syncRunId: runId, page, pageSize: 25 })]);
  if (!run) notFound();
  const counts: [string, number][] = [
    ["Read from the source", run.counts.fetched],
    ["Refused by the collector", run.counts.rejectedByCollector],
    ["Sent to DealsHub", run.counts.submitted],
    ["New offers (waiting for review unless the source publishes directly)", run.counts.created],
    ["Seen again (re-verified)", run.counts.reverified],
    ["Already known, nothing to change", run.counts.unchanged],
    ["Waiting to be matched to a product", run.counts.held],
    ["Refused by DealsHub", run.counts.rejected],
    ["Earlier prices replaced", run.counts.superseded],
    ["New weekly flyers (drafts unless the source publishes directly)", run.counts.flyersCreated ?? 0],
    ["Flyers seen again", run.counts.flyersReverified ?? 0],
  ];

  return (
    <div className="grid max-w-4xl gap-8">
      <AdminPageHeader
        title={`Run of ${run.source?.name ?? "a deleted source"}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <SyncRunStatusBadge status={run.status} />
            <span>
              {run.trigger === "manual" ? "Started by staff" : "Scheduled"} · queued {formatDateTime(run.queuedAt)}
            </span>
          </span>
        }
      />
      {query.queued ? (
        <Alert>
          <AlertDescription>Collection queued. A collector picks it up within a minute when one is running; reload to follow it.</AlertDescription>
        </Alert>
      ) : null}
      {run.errorMessage ? (
        <Alert variant={run.status === "failed" ? "destructive" : "default"}>
          <AlertDescription>{run.errorMessage}</AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[1fr_auto]">
            {counts.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">
            Started {run.startedAt ? formatDateTime(run.startedAt) : "not yet"} · finished {run.finishedAt ? formatDateTime(run.finishedAt) : "not yet"}
            {run.collectorId ? ` · collector ${run.collectorId}` : ""}
          </p>
          <div className="flex flex-wrap gap-4 text-sm">
            {run.source ? (
              <Link href={`/admin/sources/${run.source.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                Source
              </Link>
            ) : null}
            {run.counts.held > 0 ? (
              <Link href="/admin/matching/listings" className="font-medium text-primary underline-offset-4 hover:underline">
                Listings to match
              </Link>
            ) : null}
            {run.counts.created > 0 ? (
              <Link href="/admin/deals" className="font-medium text-primary underline-offset-4 hover:underline">
                Deals waiting for review
              </Link>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <section aria-labelledby="refused" className="grid gap-3">
        <h2 id="refused" className="text-lg font-semibold">
          Refused records
        </h2>
        <p className="text-sm text-muted-foreground">Kept for 90 days. Nothing here was published.</p>
        {rejections.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">None.</p>
        ) : (
          <ul className="grid gap-2">
            {rejections.items.map((rejection) => (
              <li key={rejection.id} className="rounded-lg border p-3 text-sm">
                <p className="font-medium">
                  {rejection.externalId ?? "Record without an id"}{" "}
                  <span className="font-normal text-muted-foreground">({rejection.stage === "collector" ? "refused by the collector" : "refused by DealsHub"})</span>
                </p>
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {rejection.reasons.map((reason, index) => (
                    <li key={index}>
                      {reason.path ? <span className="font-mono text-xs">{reason.path}: </span> : null}
                      {reason.message}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
        <PaginationLinks meta={rejections.meta} basePath={`/admin/sync-runs/${run.id}`} query={{}} />
      </section>
    </div>
  );
}
