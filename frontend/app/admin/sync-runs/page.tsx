import { HistoryIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { SyncRunStatusBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listSyncRuns } from "@/services/server/admin-service";
import { SYNC_RUN_STATUS_LABELS, type SyncRunStatus } from "@/types/sources";

export const metadata: Metadata = { title: "Collection runs" };

type SearchParams = PageProps<"/admin/sync-runs">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const STATUSES: SyncRunStatus[] = ["queued", "running", "succeeded", "partially_succeeded", "failed", "cancelled"];

export default function SyncRunsPage({ searchParams }: PageProps<"/admin/sync-runs">) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <Runs searchParams={searchParams} />
    </Suspense>
  );
}

async function Runs({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const status = STATUSES.find((value) => value === one(params.status));
  const sourceParam = one(params.sourceId);
  const sourceId = sourceParam && /^[a-f\d]{24}$/i.test(sourceParam) ? sourceParam : undefined;
  const page = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);
  const result = await listSyncRuns({ status, sourceId, page, pageSize: 25 });
  const href = (value?: SyncRunStatus) => {
    const query = new URLSearchParams();
    if (value) query.set("status", value);
    if (sourceId) query.set("sourceId", sourceId);
    const text = query.toString();
    return text ? `/admin/sync-runs?${text}` : "/admin/sync-runs";
  };

  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Collection runs"
        description="Every collection of a source: when it ran, what it read, what became an offer, what waits for matching and what was refused."
      />
      <nav aria-label="Run status" className="flex flex-wrap gap-2">
        {[undefined, ...STATUSES].map((value) => (
          <Link
            key={value ?? "all"}
            href={href(value)}
            aria-current={value === status ? "page" : undefined}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              value === status ? "border-primary bg-primary/10 font-medium text-primary" : "hover:bg-muted",
            )}
          >
            {value ? SYNC_RUN_STATUS_LABELS[value] : "All"}
            {value && result.counts ? <span className="text-muted-foreground"> ({result.counts[value]})</span> : null}
          </Link>
        ))}
      </nav>
      {result.items.length === 0 ? (
        <EmptyState icon={HistoryIcon} title="No runs" description="Runs appear when an enabled source is collected on its schedule or by staff." />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Queued</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Read</TableHead>
                <TableHead className="text-right">New</TableHead>
                <TableHead className="text-right">Seen again</TableHead>
                <TableHead className="text-right">To match</TableHead>
                <TableHead className="text-right">Refused</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((run) => (
                <TableRow key={run.id}>
                  <TableCell>
                    <Link href={`/admin/sync-runs/${run.id}`} className="text-primary underline-offset-4 hover:underline">
                      {formatDateTime(run.queuedAt)}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{run.trigger === "manual" ? "Started by staff" : "Scheduled"}</span>
                  </TableCell>
                  <TableCell className="whitespace-normal">{run.source?.name ?? "Deleted source"}</TableCell>
                  <TableCell>
                    <SyncRunStatusBadge status={run.status} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{run.counts.fetched}</TableCell>
                  <TableCell className="text-right tabular-nums">{run.counts.created}</TableCell>
                  <TableCell className="text-right tabular-nums">{run.counts.reverified + run.counts.unchanged}</TableCell>
                  <TableCell className="text-right tabular-nums">{run.counts.held}</TableCell>
                  <TableCell className="text-right tabular-nums">{run.counts.rejected + run.counts.rejectedByCollector}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks meta={result.meta} basePath="/admin/sync-runs" query={{ status, sourceId }} />
    </div>
  );
}
