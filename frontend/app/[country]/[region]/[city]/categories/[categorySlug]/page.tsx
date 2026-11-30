import { PackageIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductCard } from "@/components/catalogue/product-card";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { breadcrumbList, jsonLd } from "@/lib/json-ld";
import { siteUrl } from "@/lib/server-env";
import { cn } from "@/lib/utils";
import { getCategory, getProductsForCity } from "@/services/server/catalogue-service";
import { getLocationContext } from "@/services/server/location-service";

type Props = PageProps<"/[country]/[region]/[city]/categories/[categorySlug]">;

function pageNumber(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(raw ?? "1", 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 1000 ? parsed : 1;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ country, region, city, categorySlug }, query] = await Promise.all([params, searchParams]);
  const [location, category] = await Promise.all([getLocationContext(country, region, city), getCategory(country, region, city, categorySlug)]);
  if (!location || !category) return { title: "Category not found", robots: { index: false, follow: false } };
  const page = pageNumber(query.page);
  const place = `${location.city.name}, ${location.region.name}`;
  const title = `${category.name} – Grocery Products in ${place}${page > 1 ? ` (page ${page})` : ""}`;
  const path = page > 1 ? `${category.path}?page=${page}` : category.path;
  return {
    title,
    description: category.description ?? `${category.name} products in our grocery catalogue for ${place}.`,
    alternates: { canonical: path },
    openGraph: { title, url: path },
    ...(category.productCount === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default function CategoryPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<CategorySkeleton />}>
      <CategoryProducts params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CategoryProducts({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ country, region, city, categorySlug }, query] = await Promise.all([params, searchParams]);
  const [location, category] = await Promise.all([getLocationContext(country, region, city), getCategory(country, region, city, categorySlug)]);
  if (!location || !category) notFound();
  const page = pageNumber(query.page);
  const products = await getProductsForCity(country, region, city, { category: category.slug, page });
  const cityPath = buildCityPath({ country, region, city });
  const trail = [
    { name: location.city.name, path: cityPath },
    { name: "Categories", path: `${cityPath}/categories` },
    ...(category.parent ? [{ name: category.parent.name, path: category.parent.path }] : []),
    { name: category.name, path: category.path },
  ];
  const siblings = category.parent ? null : category.subcategories.filter((subcategory) => subcategory.productCount > 0);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbList(trail, siteUrl)) }} />
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        {trail.slice(0, -1).map((item) => (
          <span key={item.path}>
            <Link href={item.path} className="underline-offset-4 hover:underline">
              {item.name}
            </Link>{" "}
            /{" "}
          </span>
        ))}
        <span aria-current="page">{category.name}</span>
      </nav>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">{category.name}</h1>
      {category.description ? <p className="mt-2 max-w-2xl text-muted-foreground">{category.description}</p> : null}

      {siblings && siblings.length > 0 ? (
        <nav aria-label="Subcategories" className="mt-6 flex flex-wrap gap-2">
          {siblings.map((subcategory) => (
            <Link
              key={subcategory.id}
              href={subcategory.path}
              className={cn("rounded-full border px-3 py-1 text-sm transition-colors hover:bg-muted")}
            >
              {subcategory.name} <span className="text-muted-foreground">({subcategory.productCount})</span>
            </Link>
          ))}
        </nav>
      ) : null}

      {products.items.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={PackageIcon}
          title={`No ${category.name.toLowerCase()} products yet`}
          description="Products are added to the catalogue as we confirm their details. We never list products we haven't checked."
        />
      ) : (
        <>
          <p className="mt-6 text-sm text-muted-foreground">
            {products.meta.totalItems} product{products.meta.totalItems === 1 ? "" : "s"}. Prices appear once verified offers are
            available.
          </p>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {products.items.map((product) => (
              <li key={product.id}>
                <ProductCard product={product} />
              </li>
            ))}
          </ul>
          {products.meta.totalPages > 1 ? (
            <nav aria-label="Pagination" className="mt-8 flex items-center justify-between gap-4 text-sm">
              <span className="text-muted-foreground">
                Page {products.meta.page} of {products.meta.totalPages}
              </span>
              <span className="flex gap-2">
                {products.meta.hasPreviousPage ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={page - 1 === 1 ? category.path : `${category.path}?page=${page - 1}`}>Previous</Link>
                  </Button>
                ) : null}
                {products.meta.hasNextPage ? (
                  <Button asChild variant="outline" size="sm">
                    <Link href={`${category.path}?page=${page + 1}`}>Next</Link>
                  </Button>
                ) : null}
              </span>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}

function CategorySkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-10 w-full max-w-md" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="aspect-[3/4]" />
        ))}
      </div>
    </div>
  );
}
