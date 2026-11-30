import { ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityList } from "@/components/admin/activity-list";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { CatalogueImageForm } from "@/components/admin/catalogue-image-form";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { AdminPageHeader } from "@/components/admin/page-header";
import { ProductForm } from "@/components/admin/product-form";
import { ProductStatusBadge, ReviewStatusBadge } from "@/components/admin/status-badges";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  archiveProductAction,
  deleteProductAction,
  mergeProductAction,
  removeProductImageAction,
  restoreProductAction,
  uploadProductImageAction,
} from "@/features/admin/product-actions";
import { formatBytes, formatDate, formatDateTime } from "@/lib/format";
import {
  getAdminCategoryTree,
  getAdminLocations,
  getAdminProduct,
  listAdminProducts,
  listAuditLogs,
  listBrandSuggestions,
  listProductMatchReviews,
} from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { type AdminProduct, IMAGE_PERMISSION_LABELS } from "@/types/admin";
import { SOLD_BY_LABELS } from "@/types/catalogue";

export const metadata: Metadata = { title: "Product" };

type Props = PageProps<"/admin/products/[productId]">;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function AdminProductPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <ProductDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function ReadOnlyDetails({ product }: { product: AdminProduct }) {
  const rows: [string, string][] = [
    ["Brand", product.brand ?? "—"],
    ["Size", product.size ? `${product.size.display} (${product.size.net.display})` : SOLD_BY_LABELS[product.soldBy]],
    ["Category", [product.category.name, product.subcategory?.name].filter(Boolean).join(" › ")],
    ["Barcodes", product.barcodes.map((barcode) => `${barcode.code} (${barcode.format})`).join(", ") || "—"],
    ["Sold in", product.countryCodes.join(", ")],
    ["Attributes", Object.entries(product.attributes).map(([key, value]) => `${key}: ${value}`).join("; ") || "—"],
    ["Description", product.description ?? "—"],
  ];
  return (
    <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="whitespace-pre-line">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

async function ProductDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ productId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(productId)) notFound();

  const [user, product] = await Promise.all([getCurrentUser(), getAdminProduct(productId)]);
  if (!product) notFound();
  const canWrite = can(user, "products:write") && !product.merged;
  const mergeQuery = one(query.mergeQ)?.trim().slice(0, 100) || undefined;

  const [tree, locations, brands, reviews, history, mergeResults] = await Promise.all([
    canWrite ? getAdminCategoryTree() : Promise.resolve([]),
    canWrite ? getAdminLocations() : Promise.resolve([]),
    canWrite ? listBrandSuggestions() : Promise.resolve([]),
    listProductMatchReviews(product.id),
    can(user, "audit:read") ? listAuditLogs({ entityType: "product", entityId: product.id, pageSize: 10 }) : Promise.resolve(null),
    canWrite && mergeQuery ? listAdminProducts({ q: mergeQuery, status: "active", pageSize: 10 }) : Promise.resolve(null),
  ]);
  const fields = { productId: product.id };
  const mergeTargets = mergeResults?.items.filter((candidate) => candidate.id !== product.id) ?? [];

  return (
    <div className="grid max-w-4xl gap-8">
      <AdminPageHeader
        title={product.displayName}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <ProductStatusBadge product={product} />
            <span>
              {product.size?.display ?? SOLD_BY_LABELS[product.soldBy]} · {[product.category.name, product.subcategory?.name].filter(Boolean).join(" › ")}
            </span>
          </span>
        }
        actions={
          product.publiclyVisible && product.publicPath ? (
            <Button asChild variant="outline">
              <Link href={product.publicPath}>
                View on the website <ExternalLinkIcon aria-hidden />
              </Link>
            </Button>
          ) : null
        }
      />

      {query.created ? (
        <Alert>
          <AlertDescription>Product created. {product.enabled ? "" : "It stays hidden from the website until you enable it."}</AlertDescription>
        </Alert>
      ) : null}
      {query.merged ? (
        <Alert>
          <AlertDescription>The duplicate was merged into this product. Its old page now redirects here.</AlertDescription>
        </Alert>
      ) : null}
      {product.merged ? (
        <Alert>
          <AlertDescription>
            Merged on {formatDate(product.merged.at)} into{" "}
            {product.merged.into ? (
              <Link href={`/admin/products/${product.merged.into.id}`} className="font-medium underline underline-offset-4">
                {product.merged.into.name}
              </Link>
            ) : (
              "another product"
            )}
            . This record is kept so that old links keep working; it can no longer be edited.
          </AlertDescription>
        </Alert>
      ) : !product.publiclyVisible ? (
        <Alert>
          <AlertDescription>Not on the website: {product.hiddenReasons.join("; ")}.</AlertDescription>
        </Alert>
      ) : null}

      {reviews.some((review) => review.status === "pending") ? (
        <Card className="border-amber-500/40">
          <CardHeader>
            <CardTitle>Possible duplicates</CardTitle>
            <CardDescription>A reviewer decides whether these are the same product.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {reviews
                .filter((review) => review.status === "pending")
                .map((review) => {
                  const other = review.product?.id === product.id ? review.candidate : review.product;
                  return (
                    <li key={review.id} className="flex flex-wrap items-center gap-2">
                      <ReviewStatusBadge status={review.status} />
                      <span>{other?.displayName ?? "A deleted product"}</span>
                      <Link href={`/admin/matching/${review.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                        Review
                      </Link>
                    </li>
                  );
                })}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
          {product.identity.tokens.length > 0 ? (
            <CardDescription>
              Matched on: {product.identity.brandKey ? `brand “${product.identity.brandKey}”, ` : ""}words “{product.identity.tokens.join(" ")}”
              {product.size ? `, ${product.size.net.display}` : ""}.
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <ProductForm product={product} categories={tree} countries={locations.map(({ code, name, enabled }) => ({ code, name, enabled }))} brands={brands} />
          ) : (
            <ReadOnlyDetails product={product} />
          )}
        </CardContent>
      </Card>

      {!product.merged ? (
        <Card>
          <CardHeader>
            <CardTitle>Image</CardTitle>
            <CardDescription>Pack shots are copyrighted. Without an image, the website shows the category icon.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-6">
            {product.image ? (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={product.image.thumbnailUrl}
                  alt={product.displayName}
                  width={product.image.thumbnailWidth}
                  height={product.image.thumbnailHeight}
                  className="size-32 rounded-lg border bg-white object-contain"
                />
                <div className="grid gap-1 text-sm">
                  <p>{IMAGE_PERMISSION_LABELS[product.image.permissionBasis]}</p>
                  {product.image.sourceUrl ? <p className="text-muted-foreground break-all">Source: {product.image.sourceUrl}</p> : null}
                  {product.image.permissionNotes ? <p className="text-muted-foreground">{product.image.permissionNotes}</p> : null}
                  <p className="text-xs text-muted-foreground">
                    {product.image.width} × {product.image.height} px · {formatBytes(product.image.bytes)} · uploaded{" "}
                    {formatDateTime(product.image.uploadedAt)}
                  </p>
                  {canWrite ? (
                    <div className="mt-2">
                      <ConfirmAction
                        action={removeProductImageAction}
                        fields={fields}
                        triggerLabel="Remove image"
                        title="Remove this image?"
                        description="The website will show the category icon instead. The file is deleted."
                        confirmLabel="Remove image"
                        destructive
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No image uploaded.</p>
            )}
            {canWrite ? <CatalogueImageForm action={uploadProductImageAction} fields={fields} hasImage={!!product.image} idPrefix="product-image" /> : null}
          </CardContent>
        </Card>
      ) : null}

      {can(user, "deals:read") && !product.merged ? (
        <Card>
          <CardHeader>
            <CardTitle>Deals</CardTitle>
            <CardDescription>Offers for this product, entered with their source and checked by a data reviewer.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {can(user, "deals:write") && !product.archived ? (
              <Button asChild>
                <Link href={`/admin/deals/new?productId=${product.id}`}>Add deal</Link>
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href={`/admin/deals?status=all&productId=${product.id}`}>See this product&apos;s deals</Link>
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {canWrite && !product.archived ? (
        <Card>
          <CardHeader>
            <CardTitle>Merge into another product</CardTitle>
            <CardDescription>
              When this product is a confirmed duplicate, merge it into the product to keep: that product receives its barcodes,
              countries and (if it has none) its image and description, and this page redirects there.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <form method="get" role="search" className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="grid flex-1 gap-1.5">
                <Label htmlFor="merge-q">Find the product to keep</Label>
                <Input id="merge-q" name="mergeQ" defaultValue={mergeQuery ?? ""} placeholder="Name, brand or barcode" maxLength={100} />
              </div>
              <Button type="submit" variant="outline">
                Search
              </Button>
            </form>
            {mergeResults ? (
              mergeTargets.length === 0 ? (
                <p className="text-sm text-muted-foreground">No other active product matches “{mergeQuery}”.</p>
              ) : (
                <ul className="grid gap-2">
                  {mergeTargets.map((target) => (
                    <li key={target.id} className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm">
                        <Link href={`/admin/products/${target.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
                          {target.displayName}
                        </Link>{" "}
                        <span className="text-muted-foreground">{target.size?.display ?? SOLD_BY_LABELS[target.soldBy]}</span>
                      </span>
                      <ConfirmAction
                        action={mergeProductAction}
                        fields={{ productId: product.id, targetId: target.id }}
                        triggerLabel="Merge into this"
                        title={`Merge “${product.displayName}” into “${target.displayName}”?`}
                        description="This product is retired and its page redirects to the product kept. Merges cannot be undone."
                        confirmLabel="Merge"
                        destructive
                      />
                    </li>
                  ))}
                </ul>
              )
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {canWrite ? (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle>Archive or delete</CardTitle>
            <CardDescription>
              Archiving hides the product and keeps its history. Deleting is for products created by mistake.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-start gap-3">
            {product.archived ? (
              <ConfirmAction
                action={restoreProductAction}
                fields={fields}
                triggerLabel="Restore product"
                title={`Restore ${product.displayName}?`}
                description="It comes back disabled. Enable it in the details above to show it on the website."
                confirmLabel="Restore"
              />
            ) : (
              <ConfirmAction
                action={archiveProductAction}
                fields={fields}
                triggerLabel="Archive product"
                title={`Archive ${product.displayName}?`}
                description="It will be hidden from the website. You can restore it later."
                confirmLabel="Archive"
                destructive
              />
            )}
            {product.mergedFromCount === 0 ? (
              <ConfirmAction
                action={deleteProductAction}
                fields={fields}
                triggerLabel="Delete permanently"
                title={`Delete ${product.displayName} permanently?`}
                description="This cannot be undone. The deletion is recorded in the audit log."
                confirmLabel="Delete"
                destructive
              />
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {history ? (
        <section aria-labelledby="product-history" className="grid gap-3">
          <h2 id="product-history" className="text-lg font-semibold">
            History
          </h2>
          <ActivityList entries={history.items} />
        </section>
      ) : null}
    </div>
  );
}
