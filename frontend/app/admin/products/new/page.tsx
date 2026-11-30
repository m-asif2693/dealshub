import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { ProductForm } from "@/components/admin/product-form";
import { getAdminCategoryTree, getAdminLocations, listBrandSuggestions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Add product" };

export default function NewProductPage({ searchParams }: PageProps<"/admin/products/new">) {
  return (
    <div className="grid max-w-4xl gap-6">
      <AdminPageHeader
        title="Add product"
        description="Enter a real product as printed on its package. Prices are not part of the catalogue: they come with verified offers."
      />
      <Suspense fallback={<AdminContentSkeleton />}>
        <NewProduct searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewProduct({ searchParams }: { searchParams: PageProps<"/admin/products/new">["searchParams"] }) {
  const params = await searchParams;
  const categoryId = Array.isArray(params.categoryId) ? params.categoryId[0] : params.categoryId;
  const [user, tree, locations, brands] = await Promise.all([getCurrentUser(), getAdminCategoryTree(), getAdminLocations(), listBrandSuggestions()]);
  if (!can(user, "products:write")) {
    return <p className="text-sm text-muted-foreground">Your role can view products but not add them.</p>;
  }
  return (
    <ProductForm
      categories={tree}
      countries={locations.map(({ code, name, enabled }) => ({ code, name, enabled }))}
      brands={brands}
      {...(categoryId ? { defaultCategoryId: categoryId } : {})}
    />
  );
}
