import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { VisibilityBadge } from "@/components/admin/status-badges";
import { CategoryIcon } from "@/components/catalogue/category-icon";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { moveCategoryAction } from "@/features/admin/category-actions";
import { cn } from "@/lib/utils";
import { getAdminCategoryTree } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";
import type { AdminCategory } from "@/types/admin";

export const metadata: Metadata = { title: "Categories" };

export default function AdminCategoriesPage({ searchParams }: PageProps<"/admin/categories">) {
  return (
    <Suspense fallback={<AdminContentSkeleton />}>
      <CategoriesTree searchParams={searchParams} />
    </Suspense>
  );
}

function MoveButtons({ category, first, last }: { category: AdminCategory; first: boolean; last: boolean }) {
  return (
    <div className="flex gap-1">
      {(["up", "down"] as const).map((direction) => (
        <form key={direction} action={moveCategoryAction}>
          <input type="hidden" name="categoryId" value={category.id} />
          <input type="hidden" name="direction" value={direction} />
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            disabled={direction === "up" ? first : last}
            aria-label={`Move ${category.name} ${direction}`}
          >
            {direction === "up" ? <ArrowUpIcon aria-hidden /> : <ArrowDownIcon aria-hidden />}
          </Button>
        </form>
      ))}
    </div>
  );
}

function CategoryRow({
  category,
  depth,
  first,
  last,
  canWrite,
}: {
  category: AdminCategory;
  depth: 0 | 1;
  first: boolean;
  last: boolean;
  canWrite: boolean;
}) {
  return (
    <TableRow className={cn(depth === 1 && "bg-muted/30")}>
      <TableCell>
        <div className={cn("flex items-center gap-3", depth === 1 && "pl-8")}>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
            <CategoryIcon icon={category.icon} className="size-4" />
          </span>
          <span>
            <Link href={`/admin/categories/${category.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
              {category.name}
            </Link>
            <span className="block text-xs text-muted-foreground">/{category.slug}</span>
          </span>
        </div>
      </TableCell>
      <TableCell>{category.country ? `${category.country.name} only` : "All countries"}</TableCell>
      <TableCell className="text-right tabular-nums">{category.productCount}</TableCell>
      <TableCell>
        <VisibilityBadge enabled={category.effectiveEnabled} archived={false} />
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {canWrite && depth === 0 ? (
            <Button asChild variant="ghost" size="sm">
              <Link href={`/admin/categories/new?parentId=${category.id}`}>
                <PlusIcon aria-hidden /> Subcategory
              </Link>
            </Button>
          ) : null}
          {canWrite ? <MoveButtons category={category} first={first} last={last} /> : null}
        </div>
      </TableCell>
    </TableRow>
  );
}

async function CategoriesTree({ searchParams }: { searchParams: PageProps<"/admin/categories">["searchParams"] }) {
  const [params, user, tree] = await Promise.all([searchParams, getCurrentUser(), getAdminCategoryTree()]);
  const canWrite = can(user, "categories:write");

  return (
    <div className="grid gap-6">
      <AdminPageHeader
        title="Categories"
        description="Two levels: categories and their subcategories. Disabled categories hide their subcategories and products from the website."
        actions={
          canWrite ? (
            <Button asChild>
              <Link href="/admin/categories/new">
                <PlusIcon aria-hidden /> Add category
              </Link>
            </Button>
          ) : null
        }
      />
      {params.deleted ? (
        <Alert>
          <AlertDescription>The category was deleted.</AlertDescription>
        </Alert>
      ) : null}
      <div className="overflow-x-auto rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Category</TableHead>
              <TableHead>Available in</TableHead>
              <TableHead className="text-right">Products</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tree.flatMap((top, index) => [
              <CategoryRow key={top.id} category={top} depth={0} first={index === 0} last={index === tree.length - 1} canWrite={canWrite} />,
              ...top.children.map((child, childIndex) => (
                <CategoryRow
                  key={child.id}
                  category={child}
                  depth={1}
                  first={childIndex === 0}
                  last={childIndex === top.children.length - 1}
                  canWrite={canWrite}
                />
              )),
            ])}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
