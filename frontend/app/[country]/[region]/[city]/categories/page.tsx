import { LayoutGridIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CategoryCard } from "@/components/catalogue/category-card";
import { CategoryIcon } from "@/components/catalogue/category-icon";
import { EmptyState } from "@/components/common/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { getCategoriesForCity } from "@/services/server/catalogue-service";
import { getLocationContext } from "@/services/server/location-service";

type Props = PageProps<"/[country]/[region]/[city]/categories">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  if (!location) return { title: "Location not available", robots: { index: false, follow: false } };
  const categories = (await getCategoriesForCity(country, region, city)).filter((category) => category.productCount > 0);
  const place = `${location.city.name}, ${location.region.name}`;
  const path = `${buildCityPath({ country, region, city })}/categories`;
  const title = `Grocery Categories in ${place}`;
  return {
    title,
    description: `Browse grocery products by category in ${place}: dairy, produce, bakery, pantry and more.`,
    alternates: { canonical: path },
    openGraph: { title, url: path },
    // An empty catalogue is not worth indexing yet.
    ...(categories.length === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default function CityCategoriesPage({ params }: Props) {
  return (
    <Suspense fallback={<CategoriesSkeleton />}>
      <Categories params={params} />
    </Suspense>
  );
}

async function Categories({ params }: { params: Props["params"] }) {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  if (!location) notFound();
  const categories = (await getCategoriesForCity(country, region, city)).filter((category) => category.productCount > 0);
  const cityPath = buildCityPath({ country, region, city });

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href={cityPath} className="underline-offset-4 hover:underline">
          {location.city.name}
        </Link>{" "}
        / Categories
      </nav>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Grocery categories</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">Products in our catalogue for {location.city.name}, grouped the way you shop.</p>

      {categories.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={LayoutGridIcon}
          title="The product catalogue is being built"
          description="Products are added as we confirm their details. Categories appear here once they have products."
        />
      ) : (
        <ul className="mt-8 grid gap-8">
          {categories.map((category) => (
            <li key={category.id} className="grid gap-3">
              <h2 className="flex items-center gap-2 text-xl font-semibold">
                <CategoryIcon icon={category.icon} className="size-5 text-muted-foreground" />
                <Link href={category.path} className="underline-offset-4 hover:underline">
                  {category.name}
                </Link>
                <span className="text-sm font-normal text-muted-foreground">({category.productCount})</span>
              </h2>
              {category.subcategories.some((subcategory) => subcategory.productCount > 0) ? (
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {category.subcategories
                    .filter((subcategory) => subcategory.productCount > 0)
                    .map((subcategory) => (
                      <li key={subcategory.id}>
                        <CategoryCard category={subcategory} />
                      </li>
                    ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CategoriesSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-10 w-full max-w-md" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-20" />
        ))}
      </div>
    </div>
  );
}
