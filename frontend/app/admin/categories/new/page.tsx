import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { CategoryForm } from "@/components/admin/category-form";
import { AdminPageHeader } from "@/components/admin/page-header";
import { getAdminCategoryTree, getAdminLocations } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Add category" };

export default function NewCategoryPage({ searchParams }: PageProps<"/admin/categories/new">) {
  return (
    <div className="grid max-w-4xl gap-6">
      <AdminPageHeader title="Add category" description="Categories are DealsHub's own grouping of products; they hold no data from retailers." />
      <Suspense fallback={<AdminContentSkeleton />}>
        <NewCategory searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewCategory({ searchParams }: { searchParams: PageProps<"/admin/categories/new">["searchParams"] }) {
  const params = await searchParams;
  const parentId = Array.isArray(params.parentId) ? params.parentId[0] : params.parentId;
  const [user, tree, locations] = await Promise.all([getCurrentUser(), getAdminCategoryTree(), getAdminLocations()]);
  if (!can(user, "categories:write")) {
    return <p className="text-sm text-muted-foreground">Your role can view categories but not add them.</p>;
  }
  return (
    <CategoryForm
      parents={tree.map((top) => ({ id: top.id, name: top.name, countryCode: top.country?.code ?? null }))}
      countries={locations.map(({ code, name }) => ({ code, name }))}
      {...(parentId ? { defaultParentId: parentId } : {})}
    />
  );
}
