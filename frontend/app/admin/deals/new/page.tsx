import { PackageIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { DealForm } from "@/components/admin/deal-form";
import { AdminPageHeader } from "@/components/admin/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateRange } from "@/lib/format";
import { getAdminFlyer, getAdminLocations, getAdminProduct, listAdminProducts, listRetailerOptions, listStoreOptions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import type { AdminFlyer } from "@/types/flyers";

export const metadata: Metadata = { title: "Add deal" };

type SearchParams = PageProps<"/admin/deals/new">["searchParams"];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Step 1 picks the catalogue product; step 2 is the deal form for that product. */
export default function NewDealPage({ searchParams }: PageProps<"/admin/deals/new">) {
  return (
    <div className="grid max-w-4xl gap-6">
      <AdminPageHeader
        title="Add deal"
        description="Enter an offer exactly as the retailer advertises it, with its source. Nothing is estimated: unknown dates and regular prices stay empty."
      />
      <Suspense fallback={<AdminContentSkeleton />}>
        <NewDeal searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const OBJECT_ID = /^[a-f\d]{24}$/i;

/** The flyer an offer is being taken from (from "Add an offer from this flyer"). */
function FlyerBanner({ flyer }: { flyer: AdminFlyer }) {
  return (
    <div className="rounded-xl border bg-muted/40 p-4">
      <p className="text-xs font-medium text-muted-foreground uppercase">From the flyer</p>
      <p className="font-semibold">
        <Link href={`/admin/flyers/${flyer.id}`} className="underline-offset-4 hover:underline">
          {flyer.title}
        </Link>
      </p>
      <p className="text-sm text-muted-foreground">
        {flyer.retailer.name} · {formatDateRange(flyer.startDate, flyer.expiryDate)}
      </p>
    </div>
  );
}

async function NewDeal({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const productParam = one(params.productId);
  const productId = productParam && OBJECT_ID.test(productParam) ? productParam : undefined;
  const flyerParam = one(params.flyerId);
  const user = await getCurrentUser();
  if (!can(user, "deals:write")) {
    return <p className="text-sm text-muted-foreground">Your role can view deals but not add them.</p>;
  }
  const flyer = flyerParam && OBJECT_ID.test(flyerParam) ? await getAdminFlyer(flyerParam) : null;
  if (flyer && flyer.status === "withdrawn") {
    return (
      <EmptyState
        icon={PackageIcon}
        title="This flyer was withdrawn"
        description="Offers can no longer be taken from it."
        action={
          <Button asChild variant="outline">
            <Link href={`/admin/flyers/${flyer.id}`}>Back to the flyer</Link>
          </Button>
        }
      />
    );
  }
  if (!productId) {
    return (
      <div className="grid gap-4">
        {flyer ? <FlyerBanner flyer={flyer} /> : null}
        <ChooseProduct q={one(params.q)?.trim().slice(0, 100) ?? ""} flyerId={flyer?.id} />
      </div>
    );
  }

  const [product, retailers, stores, locations] = await Promise.all([getAdminProduct(productId), listRetailerOptions(), listStoreOptions(), getAdminLocations()]);
  if (!product || product.merged || product.archived) {
    return (
      <EmptyState
        icon={PackageIcon}
        title="This product can't take new deals"
        description={product?.merged ? "It was merged into another product." : product?.archived ? "It is archived. Restore it first." : "It was not found."}
        action={
          <Button asChild variant="outline">
            <Link href="/admin/deals/new">Choose another product</Link>
          </Button>
        }
      />
    );
  }
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/40 p-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground uppercase">Product</p>
          <p className="font-semibold">
            <Link href={`/admin/products/${product.id}`} className="underline-offset-4 hover:underline">
              {product.displayName}
            </Link>
          </p>
          <p className="text-sm text-muted-foreground">
            {product.size?.display ?? (product.soldBy === "weight" ? "Sold by weight" : "Sold by the piece")}
            {product.enabled ? "" : " · disabled (its deals stay hidden until it is enabled)"}
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={flyer ? `/admin/deals/new?flyerId=${flyer.id}` : "/admin/deals/new"}>Change product</Link>
        </Button>
      </div>
      {flyer ? <FlyerBanner flyer={flyer} /> : null}
      <DealForm
        {...(flyer
          ? {
              flyer: {
                id: flyer.id,
                title: flyer.title,
                retailerId: flyer.retailer.id,
                scope: flyer.scope,
                storeId: flyer.store?.id ?? null,
                cityId: flyer.scope === "city" ? (flyer.cities[0]?.id ?? null) : null,
                regionId: flyer.region?.id ?? null,
                startDate: flyer.startDate,
                expiryDate: flyer.expiryDate,
                flyerUrl: flyer.flyerUrl,
                pageCount: flyer.pages.length,
              },
            }
          : {})}
        product={{
          id: product.id,
          displayName: product.displayName,
          size: product.size?.display ?? null,
          soldBy: product.soldBy,
          countryCodes: product.countryCodes,
        }}
        retailers={retailers.filter((retailer) => !retailer.archived)}
        stores={stores}
        countries={locations}
        canReview={can(user, "deals:review")}
      />
    </div>
  );
}

async function ChooseProduct({ q, flyerId }: { q: string; flyerId?: string | undefined }) {
  const result = q ? await listAdminProducts({ q, status: "active", page: 1, pageSize: 20 }) : null;
  return (
    <div className="grid gap-4">
      <form method="get" role="search" className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_auto] sm:items-end">
        {flyerId ? <input type="hidden" name="flyerId" value={flyerId} /> : null}
        <label className="grid gap-1.5 text-sm font-medium">
          Find the product (name, brand or barcode)
          <Input name="q" defaultValue={q} maxLength={100} autoFocus />
        </label>
        <Button type="submit">Search</Button>
      </form>
      {result === null ? (
        <p className="text-sm text-muted-foreground">
          Deals point to a catalogue product, so every store&apos;s price for it can be compared. If the product isn&apos;t in the
          catalogue yet,{" "}
          <Link href="/admin/products/new" className="font-medium text-primary underline-offset-4 hover:underline">
            add it first
          </Link>
          .
        </p>
      ) : result.items.length === 0 ? (
        <EmptyState
          icon={PackageIcon}
          title={`No product matches “${q}”`}
          description="Try another word or the barcode, or add the product to the catalogue first."
          action={
            <Button asChild variant="outline">
              <Link href="/admin/products/new">Add product</Link>
            </Button>
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>
                  <span className="sr-only">Choose</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.items.map((product) => (
                <TableRow key={product.id}>
                  <TableCell className="font-medium">{product.displayName}</TableCell>
                  <TableCell>{product.size?.display ?? (product.soldBy === "weight" ? "By weight" : "By the piece")}</TableCell>
                  <TableCell>{[product.category.name, product.subcategory?.name].filter(Boolean).join(" › ")}</TableCell>
                  <TableCell className="text-right">
                    <Button asChild size="sm">
                      <Link href={`/admin/deals/new?productId=${product.id}${flyerId ? `&flyerId=${flyerId}` : ""}`} aria-label={`Add a deal for ${product.displayName}`}>
                        Choose
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
