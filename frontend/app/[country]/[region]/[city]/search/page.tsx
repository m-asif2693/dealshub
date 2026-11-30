import { SearchXIcon, StoreIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { ProductResult } from "@/components/search/product-result";
import { SearchBox } from "@/components/search/search-box";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { searchCatalogue } from "@/services/server/deal-service";
import { getLocationContext } from "@/services/server/location-service";

type Props = PageProps<"/[country]/[region]/[city]/search">;

function readQuery(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim().slice(0, 100) ?? "";
}

function pageNumber(value: string | string[] | undefined): number {
  const parsed = Number.parseInt((Array.isArray(value) ? value[0] : value) ?? "1", 10);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 1000 ? parsed : 1;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ country, region, city }, query] = await Promise.all([params, searchParams]);
  const location = await getLocationContext(country, region, city);
  const q = readQuery(query.q);
  return {
    title: location ? (q ? `“${q}” in ${location.city.name}` : `Search ${location.city.name}`) : "Search",
    // Search results are never indexed (spec 14: thin, duplicate pages).
    robots: { index: false, follow: true },
  };
}

/** Search across the catalogue, retailers and stores of a city (spec 14). */
export default function SearchPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<SearchSkeleton />}>
      <SearchResults params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function SearchResults({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ country, region, city }, query] = await Promise.all([params, searchParams]);
  const location = await getLocationContext(country, region, city);
  if (!location) notFound();
  const q = readQuery(query.q);
  const page = pageNumber(query.page);
  const cityPath = buildCityPath({ country, region, city });
  const searchPath = `${cityPath}/search`;
  const found = q ? await searchCatalogue(country, region, city, q, page) : null;
  const products = found?.result.products ?? [];
  const retailers = found?.result.retailers ?? [];
  const stores = found?.result.stores ?? [];
  const pageHref = (target: number) => `${searchPath}?q=${encodeURIComponent(q)}${target > 1 ? `&page=${target}` : ""}`;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href={cityPath} className="underline-offset-4 hover:underline">
          {location.city.name}
        </Link>{" "}
        / <span aria-current="page">Search</span>
      </nav>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">{q ? <>Results for “{q}”</> : `Search ${location.city.name}`}</h1>
      <div className="mt-4 max-w-2xl">
        <SearchBox
          key={q}
          searchPath={searchPath}
          location={{ country: location.country.slug, region: location.region.slug, city: location.city.slug }}
          defaultValue={q}
          variant="hero"
        />
      </div>

      {!q ? (
        <p className="mt-6 text-muted-foreground">Search by product name, brand, barcode or store. Prices shown are verified offers only.</p>
      ) : products.length === 0 && retailers.length === 0 && stores.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={SearchXIcon}
          title={`No results for “${q}”`}
          description="Check the spelling, try fewer or shorter words, or browse the categories. Products are added to the catalogue as we confirm their details."
          action={
            <Button asChild variant="outline">
              <Link href={`${cityPath}/categories`}>Browse categories</Link>
            </Button>
          }
        />
      ) : (
        <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <section aria-labelledby="product-results">
            <h2 id="product-results" className="text-lg font-semibold">
              Products{found ? <span className="font-normal text-muted-foreground"> ({found.meta.totalItems})</span> : null}
            </h2>
            {products.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No products match “{q}”.</p>
            ) : (
              <ul className="mt-3 grid gap-3">
                {products.map((item) => (
                  <li key={item.product.id}>
                    <ProductResult item={item} />
                  </li>
                ))}
              </ul>
            )}
            {found && found.meta.totalPages > 1 ? (
              <nav aria-label="Pagination" className="mt-6 flex items-center justify-between gap-4 text-sm">
                <span className="text-muted-foreground">
                  Page {found.meta.page} of {found.meta.totalPages}
                </span>
                <span className="flex gap-2">
                  {found.meta.hasPreviousPage ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href={pageHref(page - 1)}>Previous</Link>
                    </Button>
                  ) : null}
                  {found.meta.hasNextPage ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href={pageHref(page + 1)}>Next</Link>
                    </Button>
                  ) : null}
                </span>
              </nav>
            ) : null}
          </section>
          {retailers.length > 0 || stores.length > 0 ? (
            <aside aria-labelledby="store-results" className="grid content-start gap-3">
              <h2 id="store-results" className="text-lg font-semibold">
                Stores
              </h2>
              <ul className="grid gap-2">
                {retailers.map((retailer) => (
                  <li key={retailer.id}>
                    <Link
                      href={`${cityPath}/stores#retailer-${retailer.slug}`}
                      className="flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-muted"
                    >
                      <RetailerMark name={retailer.name} logoUrl={retailer.logoUrl} className="size-9 text-xs" />
                      <span>
                        <span className="block font-medium">{retailer.name}</span>
                        <span className="text-sm text-muted-foreground">
                          {retailer.storeCount} store{retailer.storeCount === 1 ? "" : "s"} in {location.city.name}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
                {stores.map((store) => (
                  <li key={store.id}>
                    <Link href={store.path} className="flex items-center gap-3 rounded-lg border bg-card p-3 transition-colors hover:bg-muted">
                      <StoreIcon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                      <span>
                        <span className="block font-medium">{store.name}</span>
                        <span className="text-sm text-muted-foreground">{store.address.formatted}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </aside>
          ) : null}
        </div>
      )}
    </div>
  );
}

function SearchSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-12 w-full max-w-2xl" />
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-28 w-full" />
      ))}
    </div>
  );
}
