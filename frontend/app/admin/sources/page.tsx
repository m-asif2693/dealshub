import { DatabaseZapIcon, PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { PermissionBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { listAdminSources } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { COLLECTION_METHOD_LABELS, PERMISSION_STATUS_LABELS, type PermissionStatus } from "@/types/sources";

export const metadata: Metadata = { title: "Sources" };

type SearchParams = PageProps<"/admin/sources">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const PERMISSION_FILTERS: (PermissionStatus | "all")[] = ["all", "pending", "approved", "denied", "revoked"];

export default function AdminSourcesPage({ searchParams }: PageProps<"/admin/sources">) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <SourcesList searchParams={searchParams} />
    </Suspense>
  );
}

async function SourcesList({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const permissionParam = one(params.permission);
  const permission = PERMISSION_FILTERS.find((value) => value === permissionParam) ?? "all";
  const page = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);
  const retailerParam = one(params.retailerId);
  const retailerId = retailerParam && /^[a-f\d]{24}$/i.test(retailerParam) ? retailerParam : undefined;
  const [user, result] = await Promise.all([
    getCurrentUser(),
    listAdminSources({ permissionStatus: permission === "all" ? undefined : permission, retailerId, page, pageSize: 25 }),
  ]);
  const filterHref = (value: PermissionStatus | "all") => {
    const query = new URLSearchParams();
    if (value !== "all") query.set("permission", value);
    if (retailerId) query.set("retailerId", retailerId);
    const text = query.toString();
    return text ? `/admin/sources?${text}` : "/admin/sources";
  };

  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Sources"
        description="Where offers may come from. A source is collected only while a super admin has approved its permission for automated collection and publication."
        actions={
          <>
            <Button asChild variant="outline">
              <Link href="/admin/sync-runs">Collection runs</Link>
            </Button>
            {can(user, "sources:write") ? (
              <Button asChild>
                <Link href={retailerId ? `/admin/sources/new?retailerId=${retailerId}` : "/admin/sources/new"}>
                  <PlusIcon aria-hidden /> Add source
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      {params.deleted ? (
        <Alert>
          <AlertDescription>The source was deleted.</AlertDescription>
        </Alert>
      ) : null}
      <nav aria-label="Permission status" className="flex flex-wrap gap-2">
        {PERMISSION_FILTERS.map((value) => (
          <Link
            key={value}
            href={filterHref(value)}
            aria-current={value === permission ? "page" : undefined}
            className={
              value === permission
                ? "rounded-full border border-primary bg-primary/10 px-3 py-1 text-sm font-medium text-primary"
                : "rounded-full border px-3 py-1 text-sm hover:bg-muted"
            }
          >
            {value === "all" ? "All" : PERMISSION_STATUS_LABELS[value]}
          </Link>
        ))}
      </nav>

      {result.items.length === 0 ? (
        <EmptyState
          icon={DatabaseZapIcon}
          title={permission === "all" ? "No sources recorded yet" : "No sources match"}
          description="Record a retailer's official API, an authorised feed or a partner feed here, then have a super admin review its permission. Until then, offers are entered by staff."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Permission</TableHead>
                <TableHead>Collection</TableHead>
                <TableHead>Last run</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((source) => (
                <TableRow key={source.id}>
                  <TableCell className="min-w-48 whitespace-normal">
                    <Link href={`/admin/sources/${source.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {source.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{source.retailer?.name ?? "Unknown retailer"}</span>
                  </TableCell>
                  <TableCell className="text-sm whitespace-normal">{COLLECTION_METHOD_LABELS[source.collectionMethod]}</TableCell>
                  <TableCell>
                    <PermissionBadge status={source.permission.status} />
                  </TableCell>
                  <TableCell>
                    {source.enabled ? <Badge>Enabled</Badge> : <Badge variant="outline">Disabled</Badge>}
                    {source.consecutiveFailures > 0 ? (
                      <Badge variant="destructive" className="ml-1">
                        Failing
                      </Badge>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{source.lastRunAt ? formatDateTime(source.lastRunAt) : "Never"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks meta={result.meta} basePath="/admin/sources" query={{ permission: permission === "all" ? undefined : permission, retailerId }} />
    </div>
  );
}
