import { ExternalLinkIcon, StoreIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { StoreCard } from "@/components/stores/store-card";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { getLocationContext } from "@/services/server/location-service";
import { getStoresForCity } from "@/services/server/store-service";
import type { Store } from "@/types/store";

type Props = PageProps<"/[country]/[region]/[city]/stores">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  if (!location) return { title: "Location not available", robots: { index: false, follow: false } };
  const stores = await getStoresForCity(country, region, city);
  const place = `${location.city.name}, ${location.region.name}`;
  const path = `${buildCityPath({ country, region, city })}/stores`;
  const title = `Grocery Stores in ${place}`;
  return {
    title,
    description: `Supermarkets and grocery stores in ${place}: addresses, phone numbers and verified opening hours.`,
    alternates: { canonical: path },
    openGraph: { title, url: path },
    // An empty listing is not worth indexing yet.
    ...(stores.meta.totalItems === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default function CityStoresPage({ params }: Props) {
  return (
    <Suspense fallback={<StoresSkeleton />}>
      <CityStores params={params} />
    </Suspense>
  );
}

function groupByRetailer(stores: Store[]): { retailer: Store["retailer"]; stores: Store[] }[] {
  const groups = new Map<string, { retailer: Store["retailer"]; stores: Store[] }>();
  for (const store of stores) {
    const group = groups.get(store.retailer.id) ?? { retailer: store.retailer, stores: [] };
    group.stores.push(store);
    groups.set(store.retailer.id, group);
  }
  return [...groups.values()].sort((a, b) => a.retailer.name.localeCompare(b.retailer.name));
}

async function CityStores({ params }: { params: Props["params"] }) {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  if (!location) notFound();
  const result = await getStoresForCity(country, region, city);
  const groups = groupByRetailer(result.items);
  const cityPath = buildCityPath({ country, region, city });

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href={cityPath} className="underline-offset-4 hover:underline">
          {location.city.name}
        </Link>{" "}
        / Stores
      </nav>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Grocery stores in {location.city.name}</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Supermarkets listed on DealsHub with their addresses and, where verified, opening hours.
      </p>

      {groups.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={StoreIcon}
          title={`No stores listed in ${location.city.name} yet`}
          description="Stores are added as we confirm their details with each retailer. We never list stores we haven't checked."
        />
      ) : (
        <div className="mt-8 grid gap-10">
          {groups.map(({ retailer, stores }) => (
            <section key={retailer.id} id={`retailer-${retailer.slug}`} aria-labelledby={`heading-${retailer.slug}`} className="scroll-mt-24">
              <div className="flex flex-wrap items-center gap-3">
                <RetailerMark name={retailer.name} logoUrl={retailer.logoUrl} />
                <div className="min-w-0">
                  <h2 id={`heading-${retailer.slug}`} className="text-xl font-semibold">
                    {retailer.name}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {stores.length} store{stores.length === 1 ? "" : "s"} in {location.city.name}
                  </p>
                </div>
                <div className="ml-auto flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {retailer.officialFlyerUrl ? (
                    <a href={retailer.officialFlyerUrl} rel="noopener noreferrer" target="_blank" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                      Official flyer <ExternalLinkIcon className="size-3.5" aria-hidden />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : null}
                  {retailer.websiteUrl ? (
                    <a href={retailer.websiteUrl} rel="noopener noreferrer" target="_blank" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                      Website <ExternalLinkIcon className="size-3.5" aria-hidden />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  ) : null}
                </div>
              </div>
              <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {stores.map((store) => (
                  <li key={store.id}>
                    <StoreCard store={store} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {result.meta.hasNextPage ? (
            <p className="text-sm text-muted-foreground">
              Showing the first {result.items.length} of {result.meta.totalItems} stores.
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function StoresSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-10 w-80" />
      <div className="grid gap-4 pt-6 sm:grid-cols-2 lg:grid-cols-3">
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
        <Skeleton className="h-36" />
      </div>
    </div>
  );
}
