import { FilterXIcon, NewspaperIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { CleanQueryForm } from "@/components/deals/clean-query-form";
import { FlyerGrid } from "@/components/flyers/flyer-card";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { formatDateRange } from "@/lib/format";
import { breadcrumbList, jsonLd } from "@/lib/json-ld";
import { siteUrl } from "@/lib/server-env";
import { getFlyerFacets, getFlyers } from "@/services/server/flyer-service";
import { getLocationContext } from "@/services/server/location-service";
import type { Flyer } from "@/types/flyers";

type Props = PageProps<"/[country]/[region]/[city]/flyers">;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const WEEK = /^\d{4}-W\d{2}$/;

interface FlyerFilters {
  retailer?: string;
  store?: string;
  week?: string;
}

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function parseFilters(query: Record<string, string | string[] | undefined>): FlyerFilters {
  const filters: FlyerFilters = {};
  const retailer = one(query.retailer)?.trim();
  const store = one(query.store)?.trim();
  const week = one(query.week)?.trim();
  if (retailer && SLUG.test(retailer) && retailer.length <= 120) filters.retailer = retailer;
  if (store && SLUG.test(store) && store.length <= 120) filters.store = store;
  if (week && WEEK.test(week)) filters.week = week;
  return filters;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ country, region, city }, query] = await Promise.all([params, searchParams]);
  const location = await getLocationContext(country, region, city);
  if (!location) return { title: "Location not available", robots: { index: false, follow: false } };
  const filtered = Object.keys(parseFilters(query)).length > 0;
  const place = `${location.city.name}, ${location.region.name}`;
  const path = `${buildCityPath({ country, region, city })}/flyers`;
  const title = `Weekly Grocery Flyers in ${place}`;
  return {
    title,
    description: `This week's grocery flyers from supermarkets in ${place}, with their dates and a link to each retailer's original flyer.`,
    alternates: { canonical: path },
    openGraph: { title, url: path },
    ...(filtered ? { robots: { index: false, follow: true } } : {}),
  };
}

/** A city's weekly flyers (spec 11.2): current and upcoming, past ones only where permitted. */
export default function FlyersPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<FlyersSkeleton />}>
      <FlyersList params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function groupByTiming(flyers: Flyer[]) {
  const byRetailer = (a: Flyer, b: Flyer) => a.retailer.name.localeCompare(b.retailer.name) || a.startDate.localeCompare(b.startDate);
  return {
    current: flyers.filter((flyer) => flyer.timing === "current").sort(byRetailer),
    upcoming: flyers.filter((flyer) => flyer.timing === "upcoming").sort((a, b) => a.startDate.localeCompare(b.startDate) || byRetailer(a, b)),
  };
}

async function FlyersList({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ country, region, city }, query] = await Promise.all([params, searchParams]);
  const location = await getLocationContext(country, region, city);
  if (!location) notFound();
  const filters = parseFilters(query);
  const filtered = Object.keys(filters).length > 0;
  const cityPath = buildCityPath({ country, region, city });
  const basePath = `${cityPath}/flyers`;
  const [flyers, past, facets] = await Promise.all([
    getFlyers(country, region, city, filters),
    getFlyers(country, region, city, { ...filters, timing: "expired", pageSize: 24 }),
    getFlyerFacets(country, region, city),
  ]);
  const groups = flyers ? groupByTiming(flyers.items) : { current: [], upcoming: [] };
  const pastFlyers = past?.items ?? [];
  const nothing = groups.current.length === 0 && groups.upcoming.length === 0 && pastFlyers.length === 0;
  const trail = [
    { name: location.city.name, path: cityPath },
    { name: "Flyers", path: basePath },
  ];
  const hasChoices = facets.retailers.length > 0 || facets.weeks.length > 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbList(trail, siteUrl)) }} />
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href={cityPath} className="underline-offset-4 hover:underline">
          {location.city.name}
        </Link>{" "}
        / <span aria-current="page">Flyers</span>
      </nav>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Weekly flyers in {location.city.name}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Grocery flyers for {location.city.name}, with the dates printed on them. Every flyer links to the retailer&apos;s original; where the
        retailer allows it, you can also read it here.
      </p>

      {hasChoices ? (
        <CleanQueryForm action={basePath} className="mt-6 grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
          <label className="grid gap-1.5 text-sm font-medium">
            Retailer
            <NativeSelect name="retailer" defaultValue={filters.retailer ?? ""} className="w-full">
              <NativeSelectOption value="">All retailers</NativeSelectOption>
              {facets.retailers.map((retailer) => (
                <NativeSelectOption key={retailer.slug} value={retailer.slug}>
                  {retailer.name} ({retailer.count})
                </NativeSelectOption>
              ))}
              {/* A chosen value missing from the (cached) choices stays selected. */}
              {filters.retailer && !facets.retailers.some((retailer) => retailer.slug === filters.retailer) ? (
                <NativeSelectOption value={filters.retailer}>{filters.retailer}</NativeSelectOption>
              ) : null}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Store
            <NativeSelect name="store" defaultValue={filters.store ?? ""} className="w-full">
              <NativeSelectOption value="">All stores</NativeSelectOption>
              {facets.stores.map((store) => (
                <NativeSelectOption key={store.slug} value={store.slug}>
                  {store.name}
                </NativeSelectOption>
              ))}
              {filters.store && !facets.stores.some((store) => store.slug === filters.store) ? (
                <NativeSelectOption value={filters.store}>{filters.store}</NativeSelectOption>
              ) : null}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Week
            <NativeSelect name="week" defaultValue={filters.week ?? ""} className="w-full">
              <NativeSelectOption value="">Any week</NativeSelectOption>
              {facets.weeks.map((week) => (
                <NativeSelectOption key={week.week} value={week.week}>
                  {formatDateRange(week.first, week.last)}
                </NativeSelectOption>
              ))}
              {filters.week && !facets.weeks.some((week) => week.week === filters.week) ? (
                <NativeSelectOption value={filters.week}>{filters.week}</NativeSelectOption>
              ) : null}
            </NativeSelect>
          </label>
          <Button type="submit" variant="outline">
            Show flyers
          </Button>
        </CleanQueryForm>
      ) : null}

      <div className="mt-8 grid gap-10">
        {flyers === null ? (
          <EmptyState
            icon={FilterXIcon}
            title="This filter is no longer available"
            description="The retailer or store you chose has no listing here any more."
            action={
              <Button asChild variant="outline">
                <Link href={basePath}>Show all flyers</Link>
              </Button>
            }
          />
        ) : nothing ? (
          filtered ? (
            <EmptyState
              icon={FilterXIcon}
              title="No flyers match these filters"
              description="Try another retailer, store or week."
              action={
                <Button asChild variant="outline">
                  <Link href={basePath}>Show all flyers</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={NewspaperIcon}
              title={`No flyers for ${location.city.name} right now`}
              description="Flyers appear here once we have recorded them from the retailer, with their dates and a link to the original. We never copy flyer images without permission."
            />
          )
        ) : (
          <>
            {groups.current.length > 0 ? (
              <section aria-labelledby="flyers-current" className="grid gap-4">
                <h2 id="flyers-current" className="text-xl font-semibold">
                  Current flyers
                </h2>
                <FlyerGrid flyers={groups.current} />
              </section>
            ) : null}
            {groups.upcoming.length > 0 ? (
              <section aria-labelledby="flyers-upcoming" className="grid gap-4">
                <h2 id="flyers-upcoming" className="text-xl font-semibold">
                  Upcoming flyers
                </h2>
                <FlyerGrid flyers={groups.upcoming} />
              </section>
            ) : null}
            {pastFlyers.length > 0 ? (
              <section aria-labelledby="flyers-past" className="grid gap-4">
                <h2 id="flyers-past" className="text-xl font-semibold">
                  Past flyers
                </h2>
                <p className="text-sm text-muted-foreground">Kept for reference where the retailer allows it. Their offers have ended.</p>
                <FlyerGrid flyers={pastFlyers} />
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function FlyersSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-10 w-full max-w-md" />
      <Skeleton className="h-20 w-full" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="aspect-[3/5]" />
        ))}
      </div>
    </div>
  );
}
