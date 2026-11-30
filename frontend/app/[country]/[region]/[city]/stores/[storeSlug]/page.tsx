import { ExternalLinkIcon, MapPinIcon, PhoneIcon, TagsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { FlyerGrid } from "@/components/flyers/flyer-card";
import { DealGrid } from "@/components/home/city-deals";
import { StoreFavoritePanel } from "@/components/shopper/shopper-panels";
import { OpeningHoursTable } from "@/components/stores/opening-hours";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { siteUrl } from "@/lib/server-env";
import { getDeals } from "@/services/server/deal-service";
import { getFlyers } from "@/services/server/flyer-service";
import { getLocationContext } from "@/services/server/location-service";
import { getStore } from "@/services/server/store-service";
import type { Store } from "@/types/store";

type Props = PageProps<"/[country]/[region]/[city]/stores/[storeSlug]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { country, region, city, storeSlug } = await params;
  const store = await getStore(country, region, city, storeSlug);
  if (!store) return { title: "Store not found", robots: { index: false, follow: false } };
  const title = `${store.name} – Grocery Store in ${store.address.city}, ${store.address.regionCode}`;
  return {
    title,
    description: `${store.retailer.name} at ${store.address.formatted}. Address, phone number${store.hours ? ", verified opening hours" : ""} and deals on DealsHub.`,
    alternates: { canonical: store.path },
    openGraph: { title, url: store.path },
  };
}

export default function StorePage({ params }: Props) {
  return (
    <Suspense fallback={<StoreSkeleton />}>
      <StoreDetails params={params} />
    </Suspense>
  );
}

/** schema.org GroceryStore. Opening hours are included only when verified. */
function structuredData(store: Store): string {
  const data: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "GroceryStore",
    name: store.name,
    url: new URL(store.path, siteUrl).toString(),
    brand: { "@type": "Brand", name: store.retailer.name },
    address: {
      "@type": "PostalAddress",
      streetAddress: [store.address.line1, store.address.line2].filter(Boolean).join(", "),
      addressLocality: store.address.city,
      addressRegion: store.address.regionCode,
      postalCode: store.address.postalCode,
      addressCountry: store.address.countryCode,
    },
  };
  if (store.coordinates) data.geo = { "@type": "GeoCoordinates", ...store.coordinates };
  if (store.phone) data.telephone = store.phone.e164;
  if (store.hours) {
    data.openingHoursSpecification = store.hours.periods.map((period) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: `https://schema.org/${period.day.charAt(0).toUpperCase()}${period.day.slice(1)}`,
      opens: period.opens,
      // schema.org has no 24:00; Google recommends 23:59 for "until midnight".
      closes: period.closes === "24:00" ? "23:59" : period.closes,
    }));
  }
  // Escape "<" so the JSON can never close the script element.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

async function StoreDetails({ params }: { params: Props["params"] }) {
  const { country, region, city, storeSlug } = await params;
  const [location, store, deals, flyers] = await Promise.all([
    getLocationContext(country, region, city),
    getStore(country, region, city, storeSlug),
    getDeals(country, region, city, { store: storeSlug, sort: "discount_desc", pageSize: 6 }),
    getFlyers(country, region, city, { store: storeSlug, pageSize: 8 }),
  ]);
  if (!location || !store) notFound();
  const cityPath = buildCityPath({ country, region, city });
  const storeDealsPath = `${cityPath}/deals?store=${encodeURIComponent(store.slug)}`;
  const mapUrl = store.coordinates
    ? `https://www.openstreetmap.org/?mlat=${store.coordinates.latitude}&mlon=${store.coordinates.longitude}#map=17/${store.coordinates.latitude}/${store.coordinates.longitude}`
    : null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData(store) }} />
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href={cityPath} className="underline-offset-4 hover:underline">
          {location.city.name}
        </Link>{" "}
        /{" "}
        <Link href={`${cityPath}/stores`} className="underline-offset-4 hover:underline">
          Stores
        </Link>
      </nav>

      <div className="mt-3 flex flex-wrap items-center gap-4">
        <RetailerMark name={store.retailer.name} logoUrl={store.retailer.logoUrl} className="size-14" />
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">{store.name}</h1>
          <p className="text-muted-foreground">{store.retailer.name}</p>
        </div>
        <div className="sm:ml-auto">
          <Suspense fallback={null}>
            <StoreFavoritePanel storeId={store.id} path={store.path} />
          </Suspense>
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Location and contact</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <p className="flex items-start gap-2">
                <MapPinIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>
                  {store.address.formatted}
                  {mapUrl ? (
                    <>
                      {" · "}
                      <a href={mapUrl} rel="noopener noreferrer" target="_blank" className="text-primary underline-offset-4 hover:underline">
                        Open map<span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    </>
                  ) : null}
                </span>
              </p>
              {store.phone ? (
                <p className="flex items-center gap-2">
                  <PhoneIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <a href={`tel:${store.phone.e164}`} className="underline-offset-4 hover:underline">
                    {store.phone.display}
                  </a>
                </p>
              ) : null}
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {store.websiteUrl ? (
                  <a href={store.websiteUrl} rel="noopener noreferrer" target="_blank" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                    Store page <ExternalLinkIcon className="size-3.5" aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                ) : null}
                {store.retailer.officialFlyerUrl ? (
                  <a href={store.retailer.officialFlyerUrl} rel="noopener noreferrer" target="_blank" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                    {store.retailer.name} flyer <ExternalLinkIcon className="size-3.5" aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {flyers && flyers.items.length > 0 ? (
            <section aria-labelledby="store-flyers" className="grid gap-4">
              <h2 id="store-flyers" className="text-xl font-semibold">
                Flyers for this store
              </h2>
              <FlyerGrid flyers={flyers.items} />
            </section>
          ) : null}

          <section aria-labelledby="store-deals">
            <h2 id="store-deals" className="mb-4 text-xl font-semibold">
              Deals at this store
            </h2>
            {deals && deals.items.length > 0 ? (
              <div className="grid gap-4">
                <p className="text-sm text-muted-foreground">
                  Offers available at this store, including {store.retailer.name}&apos;s offers for all its stores in{" "}
                  {location.city.name}.
                </p>
                <DealGrid deals={deals.items} narrow />
                {deals.meta.totalItems > deals.items.length ? (
                  <div>
                    <Button asChild variant="outline">
                      <Link href={storeDealsPath}>See all {deals.meta.totalItems} deals at this store</Link>
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <EmptyState
                icon={TagsIcon}
                title="No verified deals for this store right now"
                description="Deals appear here once they come from an authorized source and have been verified. We never show sample prices."
              />
            )}
          </section>
        </div>

        <Card className="content-start">
          <CardHeader>
            <CardTitle>Opening hours</CardTitle>
          </CardHeader>
          <CardContent>
            {store.hours ? (
              <OpeningHoursTable hours={store.hours} timezone={store.timezone} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Opening hours haven&apos;t been verified yet. Please check with the store before you visit.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function StoreSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-12 w-96 max-w-full" />
      <div className="grid gap-6 pt-6 lg:grid-cols-[1fr_22rem]">
        <Skeleton className="h-48" />
        <Skeleton className="h-72" />
      </div>
    </div>
  );
}
