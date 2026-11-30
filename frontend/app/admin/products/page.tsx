import { PackageIcon, PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PaginationLinks } from "@/components/admin/pagination-links";
import { ProductStatusBadge } from "@/components/admin/status-badges";
import { EmptyState } from "@/components/common/empty-state";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { getAdminCategoryTree, listAdminProducts } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Products" };

type SearchParams = PageProps<"/admin/products">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const STATUSES = ["active", "archived", "merged", "all"] as const;

export default function AdminProductsPage({ searchParams }: PageProps<"/admin/products">) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <ProductsList searchParams={searchParams} />
    </Suspense>
  );
}

async function ProductsList({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = one(params.q)?.slice(0, 100) || undefined;
  const categoryParam = one(params.categoryId);
  const categoryId = categoryParam && /^[a-f\d]{24}$/i.test(categoryParam) ? categoryParam : undefined;
  const statusParam = one(params.status);
  const status = STATUSES.find((value) => value === statusParam) ?? "active";
  const page = Math.max(1, Number.parseInt(one(params.page) ?? "1", 10) || 1);

  const [user, tree, result] = await Promise.all([
    getCurrentUser(),
    getAdminCategoryTree(),
    listAdminProducts({ q, categoryId, status, page, pageSize: 25 }),
  ]);
  const canWrite = can(user, "products:write");

  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Products"
        description="The catalogue: one record per real product. Offers from several retailers will point to the same product."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href={categoryId ? `/admin/products/new?categoryId=${categoryId}` : "/admin/products/new"}>
                <PlusIcon aria-hidden /> Add product
              </Link>
            </Button>
          ) : null
        }
      />
      {params.deleted ? (
        <Alert>
          <AlertDescription>The product was deleted.</AlertDescription>
        </Alert>
      ) : null}

      <form method="get" className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_auto_auto_auto] sm:items-end" role="search">
        <div className="grid gap-1.5">
          <Label htmlFor="filter-q">Search by name, brand or barcode</Label>
          <Input id="filter-q" name="q" defaultValue={q ?? ""} maxLength={100} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-category">Category</Label>
          <NativeSelect id="filter-category" name="categoryId" defaultValue={categoryId ?? ""}>
            <NativeSelectOption value="">All</NativeSelectOption>
            {tree.map((top) => (
              <NativeSelectOptGroup key={top.id} label={top.name}>
                <NativeSelectOption value={top.id}>All of {top.name}</NativeSelectOption>
                {top.children.map((child) => (
                  <NativeSelectOption key={child.id} value={child.id}>
                    {child.name}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="filter-status">Status</Label>
          <NativeSelect id="filter-status" name="status" defaultValue={status}>
            <NativeSelectOption value="active">Active</NativeSelectOption>
            <NativeSelectOption value="archived">Archived</NativeSelectOption>
            <NativeSelectOption value="merged">Merged</NativeSelectOption>
            <NativeSelectOption value="all">All</NativeSelectOption>
          </NativeSelect>
        </div>
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>

      {result.items.length === 0 ? (
        <EmptyState
          icon={PackageIcon}
          title="No products match"
          description={q || categoryId || status !== "active" ? "Try different filters." : "Add the first product to start the catalogue."}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Barcodes</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((product) => (
                <TableRow key={product.id}>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      {product.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={product.image.thumbnailUrl} alt="" className="size-10 shrink-0 rounded-md border bg-white object-contain" />
                      ) : (
                        <span className="size-10 shrink-0 rounded-md bg-muted" aria-hidden />
                      )}
                      <span>
                        <Link href={`/admin/products/${product.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                          {product.displayName}
                        </Link>
                        {product.pendingReviewCount > 0 ? (
                          <Badge variant="outline" className="ml-2">
                            Possible duplicate
                          </Badge>
                        ) : null}
                        <span className="block text-xs text-muted-foreground">/{product.slug}</span>
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>{product.size?.display ?? (product.soldBy === "weight" ? "By weight" : "By the piece")}</TableCell>
                  <TableCell>{[product.category.name, product.subcategory?.name].filter(Boolean).join(" › ")}</TableCell>
                  <TableCell className="text-right tabular-nums">{product.barcodes.length}</TableCell>
                  <TableCell>
                    <ProductStatusBadge product={product} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatDateTime(product.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <PaginationLinks
        meta={result.meta}
        basePath="/admin/products"
        query={{ q, categoryId, status: status === "active" ? undefined : status }}
      />
    </div>
  );
}
