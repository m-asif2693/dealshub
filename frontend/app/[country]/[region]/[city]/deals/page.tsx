import { FilterXIcon, TagsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { DealFiltersForm } from "@/components/deals/deal-filters";
import { DealGrid } from "@/components/home/city-deals";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { dealsHref, isFilteredView, parseDealQuery, toDealListParams } from "@/features/deals/deal-query";
import { buildCityPath } from "@/features/location/location-cookie";
import { breadcrumbList, jsonLd } from "@/lib/json-ld";
import { siteUrl } from "@/lib/server-env";
import { getDealFacets, getDeals } from "@/services/server/deal-service";
import { getLocationContext } from "@/services/server/location-service";

type Props = PageProps<"/[country]/[region]/[city]/deals">;

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ country, region, city }, query] = await Promise.all([params, searchParams]);
  const location = await getLocationContext(country, region, city);
  if (!location) return { title: "Location not available", robots: { index: false, follow: false } };
  const { filters, page } = parseDealQuery(query);
  const place = `${location.city.name}, ${location.region.name}`;
  const path = `${buildCityPath({ country, region, city })}/deals`;
  const title = `Grocery Deals in ${place}${page > 1 ? ` (page ${page})` : ""}`;
  return {
    title,
    description: `Verified grocery deals from supermarkets in ${place}: sale prices, multi-buy offers and member prices, with each offer's dates. Prices in ${location.country.currencyCode}.`,
    // Filtered and re-sorted views are for visitors, not search results; they point to the main list.
    alternates: { canonical: isFilteredView(filters) || page === 1 ? path : `${path}?page=${page}` },
    openGraph: { title, url: path },
    ...(isFilteredView(filters) ? { robots: { index: false, follow: true } } : {}),
  };
}

/** A city's deals (spec 10): filters, sorting and pagination; only live, verified offers. */
export default function DealsPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<DealsSkeleton />}>
      <DealsList params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function DealsList({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ country, region, city }, query] = await Promise.all([params, searchParams]);
  const location = await getLocationContext(country, region, city);
  if (!location) notFound();
  const { filters, page } = parseDealQuery(query);
  const cityPath = buildCityPath({ country, region, city });
  const basePath = `${cityPath}/deals`;
  const [deals, facets] = await Promise.all([getDeals(country, region, city, toDealListParams(filters, page)), getDealFacets(country, region, city)]);
  const trail = [
    { name: location.city.name, path: cityPath },
    { name: "Deals", path: basePath },
  ];
  const filtered = isFilteredView(filters);
  const upcoming = filters.timing === "upcoming";

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbList(trail, siteUrl)) }} />
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href={cityPath} className="underline-offset-4 hover:underline">
          {location.city.name}
        </Link>{" "}
        / <span aria-current="page">Deals</span>
      </nav>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Grocery deals in {location.city.name}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Verified offers from grocery stores in {location.city.name}. Prices are before tax, in {location.country.currencyCode}; each
        offer shows its dates and when it was last checked.
      </p>

      <div className="mt-6">
        <DealFiltersForm action={basePath} facets={facets} filters={filters} currencyCode={location.country.currencyCode} />
      </div>

      <div className="mt-6">
        {deals === null ? (
          <EmptyState
            icon={FilterXIcon}
            title="This filter is no longer available"
            description="The category, retailer or store you chose has no listing here any more."
            action={
              <Button asChild variant="outline">
                <Link href={basePath}>Show all deals</Link>
              </Button>
            }
          />
        ) : deals.items.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={FilterXIcon}
              title={upcoming ? "No upcoming offers match these filters" : "No deals match these filters"}
              description="Try removing a filter or searching for something broader."
              action={
                <Button asChild variant="outline">
                  <Link href={basePath}>Clear all filters</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={TagsIcon}
              title={upcoming ? `No upcoming offers in ${location.city.name} yet` : `No verified deals in ${location.city.name} right now`}
              description="We only publish offers we can verify from authorized sources, and we never fill this page with sample prices."
            />
          )
        ) : (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {deals.meta.totalItems} {upcoming ? "upcoming offer" : "deal"}
              {deals.meta.totalItems === 1 ? "" : "s"}
            </p>
            <div className="mt-4">
              <DealGrid deals={deals.items} upcoming={upcoming} />
            </div>
            {deals.meta.totalPages > 1 ? (
              <nav aria-label="Pagination" className="mt-8 flex items-center justify-between gap-4 text-sm">
                <span className="text-muted-foreground">
                  Page {deals.meta.page} of {deals.meta.totalPages}
                </span>
                <span className="flex gap-2">
                  {deals.meta.hasPreviousPage ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href={dealsHref(basePath, filters, page - 1)}>Previous</Link>
                    </Button>
                  ) : null}
                  {deals.meta.hasNextPage ? (
                    <Button asChild variant="outline" size="sm">
                      <Link href={dealsHref(basePath, filters, page + 1)}>Next</Link>
                    </Button>
                  ) : null}
                </span>
              </nav>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function DealsSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-24 w-full" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="aspect-[3/5]" />
        ))}
      </div>
    </div>
  );
}
