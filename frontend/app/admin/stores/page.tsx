import { PlusIcon, StoreIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { HoursBadge, VisibilityBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { listAdminStores, listRetailerOptions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Stores" };

type SearchParams = PageProps<"/admin/stores">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function AdminStoresPage({ searchParams }: PageProps<"/admin/stores">) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <StoresList searchParams={searchParams} />
    </Suspense>
  );
}

async function StoresList({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = one(params.q)?.slice(0, 100) || undefined;
  const retailerParam = one(params.retailerId);
  const retailerId = retailerParam && /^[a-f\d]{24}$/i.test(retailerParam) ? retailerParam : undefined;
  const statusParam = one(params.status);
  const status = statusParam === "archived" || statusParam === "all" ? statusParam : "active";
  const page = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);

  const [user, retailers, result] = await Promise.all([
    getCurrentUser(),
    listRetailerOptions(),
    listAdminStores({ q, retailerId, status, page, pageSize: 25 }),
  ]);
  const canWrite = can(user, "stores:write");

  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Stores"
        description="Physical branches. A store shows on the website only when it, its retailer and its city are all enabled."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href={retailerId ? `/admin/stores/new?retailerId=${retailerId}` : "/admin/stores/new"}>
                <PlusIcon aria-hidden /> Add store
              </Link>
            </Button>
          ) : null
        }
      />

      <form method="get" className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end" role="search">
        <div className="grid gap-1.5">
          <Label htmlFor="filter-q">Search by name</Label>
          <Input id="filter-q" name="q" defaultValue={q ?? ""} maxLength={100} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-retailer">Retailer</Label>
          <NativeSelect id="filter-retailer" name="retailerId" defaultValue={retailerId ?? ""}>
            <NativeSelectOption value="">All retailers</NativeSelectOption>
            {retailers.map((retailer) => (
              <NativeSelectOption key={retailer.id} value={retailer.id}>
                {retailer.name} ({retailer.countryCode})
              </NativeSelectOption>
            ))}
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
          icon={StoreIcon}
          title="No stores match"
          description={q || retailerId || status !== "active" ? "Try different filters." : "Add the first store to get started."}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Store</TableHead>
                <TableHead>Retailer</TableHead>
                <TableHead>City</TableHead>
                <TableHead>Hours</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>On the website</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((store) => (
                <TableRow key={store.id}>
                  <TableCell>
                    <Link href={`/admin/stores/${store.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                      {store.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {store.address.line1}, {store.address.postalCode}
                    </div>
                  </TableCell>
                  <TableCell>{store.retailer.name}</TableCell>
                  <TableCell>
                    {store.city.name}, {store.region.code}
                  </TableCell>
                  <TableCell>
                    <HoursBadge hours={store.hours} />
                  </TableCell>
                  <TableCell>
                    <VisibilityBadge enabled={store.enabled} archived={store.archived} />
                  </TableCell>
                  <TableCell>
                    {store.publiclyVisible ? (
                      <Link href={store.publicPath} className="text-sm text-primary underline-offset-4 hover:underline">
                        View
                      </Link>
                    ) : (
                      <Badge variant="outline">Hidden</Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks
        meta={result.meta}
        basePath="/admin/stores"
        query={{ q, retailerId, status: status === "active" ? undefined : status }}
      />
    </div>
  );
}
