import { PlusIcon, WarehouseIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { IntegrationStatusBadge, VisibilityBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { listAdminRetailers } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Retailers" };

type SearchParams = PageProps<"/admin/retailers">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function AdminRetailersPage({ searchParams }: PageProps<"/admin/retailers">) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <RetailersList searchParams={searchParams} />
    </Suspense>
  );
}

async function RetailersList({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = one(params.q)?.slice(0, 100) || undefined;
  const country = one(params.country)?.match(/^[A-Z]{2}$/) ? one(params.country) : undefined;
  const statusParam = one(params.status);
  const status = statusParam === "archived" || statusParam === "all" ? statusParam : "active";
  const page = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);

  const [user, result] = await Promise.all([getCurrentUser(), listAdminRetailers({ q, country, status, page, pageSize: 25 })]);
  const canWrite = can(user, "retailers:write");

  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Retailers"
        description="Supermarket brands. Prepared retailers start disabled with no data source until their permissions are reviewed."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href="/admin/retailers/new">
                <PlusIcon aria-hidden /> Add retailer
              </Link>
            </Button>
          ) : null
        }
      />
      {params.deleted ? (
        <Alert>
          <AlertDescription>The retailer was deleted.</AlertDescription>
        </Alert>
      ) : null}

      <form method="get" className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end" role="search">
        <div className="grid gap-1.5">
          <Label htmlFor="filter-q">Search by name</Label>
          <Input id="filter-q" name="q" defaultValue={q ?? ""} maxLength={100} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-country">Country</Label>
          <NativeSelect id="filter-country" name="country" defaultValue={country ?? ""}>
            <NativeSelectOption value="">All</NativeSelectOption>
            <NativeSelectOption value="CA">Canada</NativeSelectOption>
            <NativeSelectOption value="US">United States</NativeSelectOption>
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-status">Status</Label>
          <NativeSelect id="filter-status" name="status" defaultValue={status}>
            <NativeSelectOption value="active">Active</NativeSelectOption>
            <NativeSelectOption value="archived">Archived</NativeSelectOption>
            <NativeSelectOption value="all">All</NativeSelectOption>
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          icon={WarehouseIcon}
          title="No retailers match"
          description={q || country || status !== "active" ? "Try different filters." : "Add the first retailer to get started."}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Retailer</TableHead>
                <TableHead>Country</TableHead>
                <TableHead>Integration</TableHead>
                <TableHead className="text-right">Stores</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((retailer) => (
                <TableRow key={retailer.id}>
                  <TableCell>
                    <Link href={`/admin/retailers/${retailer.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {retailer.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">/{retailer.slug}</div>
                  </TableCell>
                  <TableCell>{retailer.country.name}</TableCell>
                  <TableCell>
                    <IntegrationStatusBadge status={retailer.integrationStatus} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{retailer.storeCount}</TableCell>
                  <TableCell>
                    <VisibilityBadge enabled={retailer.enabled} archived={retailer.archived} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatDateTime(retailer.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks meta={result.meta} basePath="/admin/retailers" query={{ q, country, status: status === "active" ? undefined : status }} />
    </div>
  );
}
