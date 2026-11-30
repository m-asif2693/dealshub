import { PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityList } from "@/components/admin/activity-list";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { CatalogueImageForm } from "@/components/admin/catalogue-image-form";
import { CategoryForm } from "@/components/admin/category-form";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { AdminPageHeader } from "@/components/admin/page-header";
import { VisibilityBadge } from "@/components/admin/status-badges";
import { CategoryIcon } from "@/components/catalogue/category-icon";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { deleteCategoryAction, removeCategoryImageAction, uploadCategoryImageAction } from "@/features/admin/category-actions";
import { formatBytes, formatDateTime } from "@/lib/format";
import { getAdminCategory, getAdminCategoryTree, getAdminLocations, listAuditLogs } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import { IMAGE_PERMISSION_LABELS } from "@/types/admin";

export const metadata: Metadata = { title: "Category" };

type Props = PageProps<"/admin/categories/[categoryId]">;

export default function AdminCategoryPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <CategoryDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CategoryDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ categoryId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(categoryId)) notFound();

  const [user, category, tree, locations] = await Promise.all([
    getCurrentUser(),
    getAdminCategory(categoryId),
    getAdminCategoryTree(),
    getAdminLocations(),
  ]);
  if (!category) notFound();
  const canWrite = can(user, "categories:write");
  const history = can(user, "audit:read") ? await listAuditLogs({ entityType: "category", entityId: category.id, pageSize: 10 }) : null;
  const children = tree.find((top) => top.id === category.id)?.children ?? [];
  const fields = { categoryId: category.id };

  return (
    <div className="grid max-w-4xl gap-8">
      <AdminPageHeader
        title={
          <span className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
              <CategoryIcon icon={category.icon} className="size-5" />
            </span>
            {category.name}
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-2">
            <VisibilityBadge enabled={category.effectiveEnabled} archived={false} />
            <span>
              {category.parent ? `Subcategory of ${category.parent.name}` : "Top-level category"} ·{" "}
              {category.country ? `${category.country.name} only` : "all countries"} · {category.productCount} product
              {category.productCount === 1 ? "" : "s"}
            </span>
          </span>
        }
      />
      {query.created ? (
        <Alert>
          <AlertDescription>Category created.</AlertDescription>
        </Alert>
      ) : null}
      {category.enabled && !category.effectiveEnabled ? (
        <Alert>
          <AlertDescription>Its parent category is disabled, so this category is hidden from the website.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <CategoryForm
              category={category}
              parents={tree.map((top) => ({ id: top.id, name: top.name, countryCode: top.country?.code ?? null }))}
              countries={locations.map(({ code, name }) => ({ code, name }))}
            />
          ) : (
            <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
              <dt className="text-muted-foreground">URL name</dt>
              <dd>/{category.slug}</dd>
              <dt className="text-muted-foreground">Description</dt>
              <dd className="whitespace-pre-line">{category.description ?? "—"}</dd>
            </dl>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Image</CardTitle>
          <CardDescription>Optional. Without an image, category cards show the icon.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          {category.image ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={category.image.thumbnailUrl}
                alt={`${category.name} image`}
                width={category.image.thumbnailWidth}
                height={category.image.thumbnailHeight}
                className="h-24 w-auto rounded-lg border bg-white object-contain"
              />
              <div className="grid gap-1 text-sm">
                <p>{IMAGE_PERMISSION_LABELS[category.image.permissionBasis]}</p>
                {category.image.sourceUrl ? <p className="text-muted-foreground break-all">Source: {category.image.sourceUrl}</p> : null}
                {category.image.permissionNotes ? <p className="text-muted-foreground">{category.image.permissionNotes}</p> : null}
                <p className="text-xs text-muted-foreground">
                  {category.image.width} × {category.image.height} px · {formatBytes(category.image.bytes)} · uploaded{" "}
                  {formatDateTime(category.image.uploadedAt)}
                </p>
                {canWrite ? (
                  <div className="mt-2">
                    <ConfirmAction
                      action={removeCategoryImageAction}
                      fields={fields}
                      triggerLabel="Remove image"
                      title="Remove this image?"
                      description="Category cards will show the icon instead. The file is deleted."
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
          {canWrite ? <CatalogueImageForm action={uploadCategoryImageAction} fields={fields} hasImage={!!category.image} idPrefix="category-image" /> : null}
        </CardContent>
      </Card>

      {!category.parent ? (
        <Card>
          <CardHeader>
            <CardTitle>Subcategories</CardTitle>
            <CardDescription>{children.length === 0 ? "No subcategories yet." : `${children.length} subcategor${children.length === 1 ? "y" : "ies"}.`}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {children.length > 0 ? (
              <ul className="grid gap-1 text-sm">
                {children.map((child) => (
                  <li key={child.id}>
                    <Link href={`/admin/categories/${child.id}`} className="text-primary underline-offset-4 hover:underline">
                      {child.name}
                    </Link>{" "}
                    <span className="text-muted-foreground">
                      ({child.productCount} product{child.productCount === 1 ? "" : "s"})
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {canWrite ? (
              <div>
                <Button asChild variant="outline">
                  <Link href={`/admin/categories/new?parentId=${category.id}`}>
                    <PlusIcon aria-hidden /> Add subcategory
                  </Link>
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Products</CardTitle>
          <CardDescription>
            {category.productCount === 0 ? "No products in this category yet." : `${category.productCount} product${category.productCount === 1 ? "" : "s"}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {category.productCount > 0 ? (
            <Button asChild variant="outline">
              <Link href={`/admin/products?categoryId=${category.id}&status=all`}>View products</Link>
            </Button>
          ) : null}
          {can(user, "products:write") ? (
            <Button asChild>
              <Link href={`/admin/products/new?categoryId=${category.id}`}>
                <PlusIcon aria-hidden /> Add product
              </Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>

      {canWrite ? (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle>Delete</CardTitle>
            <CardDescription>
              Only empty categories can be deleted. To hide a category that has products, untick “Show on the website” instead.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {category.productCount === 0 && category.childCount === 0 ? (
              <ConfirmAction
                action={deleteCategoryAction}
                fields={fields}
                triggerLabel="Delete category"
                title={`Delete ${category.name}?`}
                description="This cannot be undone. The deletion is recorded in the audit log."
                confirmLabel="Delete"
                destructive
              />
            ) : (
              <p className="text-sm text-muted-foreground">This category still has products or subcategories.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {history ? (
        <section aria-labelledby="category-history" className="grid gap-3">
          <h2 id="category-history" className="text-lg font-semibold">
            History
          </h2>
          <ActivityList entries={history.items} />
        </section>
      ) : null}
    </div>
  );
}
