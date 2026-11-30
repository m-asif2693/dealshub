import { ExternalLinkIcon, FileTextIcon, InfoIcon, TagsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { flyerValidity } from "@/components/flyers/flyer-card";
import { DealGrid } from "@/components/home/city-deals";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { formatCalendarDate, formatDateRange, formatDateTime } from "@/lib/format";
import { breadcrumbList, jsonLd } from "@/lib/json-ld";
import { siteUrl } from "@/lib/server-env";
import { getDeals } from "@/services/server/deal-service";
import { getFlyer } from "@/services/server/flyer-service";
import { getLocationContext } from "@/services/server/location-service";

type Props = PageProps<"/[country]/[region]/[city]/flyers/[flyerSlug]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { country, region, city, flyerSlug } = await params;
  const [location, flyer] = await Promise.all([getLocationContext(country, region, city), getFlyer(country, region, city, flyerSlug)]);
  if (!location || !flyer) return { title: "Flyer not found", robots: { index: false, follow: false } };
  const title = `${flyer.retailer.name} ${flyer.title}, ${formatDateRange(flyer.startDate, flyer.expiryDate)} – ${location.city.name}`;
  return {
    title,
    description: `${flyer.retailer.name}'s flyer for ${flyer.placeLabel.replace(/^All /, "all ")}, valid ${formatDateRange(flyer.startDate, flyer.expiryDate)}. Open the original flyer and see its verified deals on DealsHub.`,
    alternates: { canonical: flyer.path },
    openGraph: { title, url: flyer.path },
    // Past flyers stay reachable where permitted, but are not search results.
    ...(flyer.timing === "expired" ? { robots: { index: false, follow: true } } : {}),
  };
}

export default function FlyerPage({ params }: Props) {
  return (
    <Suspense fallback={<FlyerSkeleton />}>
      <FlyerDetails params={params} />
    </Suspense>
  );
}

async function FlyerDetails({ params }: { params: Props["params"] }) {
  const { country, region, city, flyerSlug } = await params;
  const [location, flyer] = await Promise.all([getLocationContext(country, region, city), getFlyer(country, region, city, flyerSlug)]);
  if (!location || !flyer) notFound();
  const deals = flyer.timing === "expired" ? null : await getDeals(country, region, city, { flyer: flyer.slug, sort: "name_asc", pageSize: 48 });
  const cityPath = buildCityPath({ country, region, city });
  const trail = [
    { name: location.city.name, path: cityPath },
    { name: "Flyers", path: `${cityPath}/flyers` },
    { name: `${flyer.retailer.name} ${flyer.title}`, path: flyer.path },
  ];
  const showViewer = flyer.viewer.allowed && flyer.pages.length > 0;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbList(trail, siteUrl)) }} />
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href={cityPath} className="underline-offset-4 hover:underline">
          {location.city.name}
        </Link>{" "}
        /{" "}
        <Link href={`${cityPath}/flyers`} className="underline-offset-4 hover:underline">
          Flyers
        </Link>
      </nav>

      <div className="mt-3 flex flex-wrap items-center gap-4">
        <RetailerMark name={flyer.retailer.name} logoUrl={flyer.retailer.logoUrl} className="size-14" />
        <div className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">
            {flyer.retailer.name} {flyer.title}
          </h1>
          <p className="text-muted-foreground">
            {flyerValidity(flyer)} ·{" "}
            {flyer.store ? (
              <Link href={flyer.store.path} className="underline-offset-4 hover:underline">
                {flyer.store.name}
              </Link>
            ) : (
              flyer.placeLabel
            )}
          </p>
        </div>
      </div>

      {flyer.timing === "upcoming" ? (
        <Alert className="mt-6">
          <InfoIcon aria-hidden />
          <AlertDescription>This flyer starts on {formatCalendarDate(flyer.startDate)}. Its prices are not available in stores yet.</AlertDescription>
        </Alert>
      ) : null}
      {flyer.timing === "expired" ? (
        <Alert className="mt-6">
          <InfoIcon aria-hidden />
          <AlertDescription>This flyer has ended. It is kept here for reference; its prices no longer apply.</AlertDescription>
        </Alert>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild>
          <a href={flyer.flyerUrl} target="_blank" rel="noopener noreferrer nofollow">
            Open the original flyer <ExternalLinkIcon aria-hidden />
            <span className="sr-only">at {flyer.retailer.name} (opens in a new tab)</span>
          </a>
        </Button>
        {flyer.documentUrl ? (
          <Button asChild variant="outline">
            <a href={flyer.documentUrl} target="_blank" rel="noopener noreferrer nofollow">
              <FileTextIcon aria-hidden /> Open the flyer document
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </Button>
        ) : null}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        Dates as printed by {flyer.retailer.name}
        {flyer.lastVerifiedAt ? `; last checked ${formatDateTime(flyer.lastVerifiedAt, flyer.timezone)}` : ""}. Prices in {flyer.currencyCode}, before
        tax.
      </p>

      <div className="mt-10 grid gap-10">
        <section aria-labelledby="flyer-deals" className="grid gap-4">
          <h2 id="flyer-deals" className="text-xl font-semibold">
            Deals from this flyer
          </h2>
          {deals && deals.items.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">Offers from this flyer that we have verified, matched to products so you can compare prices.</p>
              <DealGrid deals={deals.items} upcoming={flyer.timing === "upcoming"} />
            </>
          ) : (
            <EmptyState
              icon={TagsIcon}
              title={flyer.timing === "expired" ? "This flyer's offers have ended" : "No verified offers from this flyer yet"}
              description={
                flyer.timing === "expired"
                  ? "See the current flyers for this week's prices."
                  : "Offers appear here once they have been matched to products and verified. Open the original flyer to see everything in it."
              }
            />
          )}
        </section>

        <section aria-labelledby="flyer-pages" className="grid gap-4">
          <h2 id="flyer-pages" className="text-xl font-semibold">
            The flyer
          </h2>
          {showViewer ? (
            <>
              <p className="text-sm text-muted-foreground">
                {flyer.pages.length} page{flyer.pages.length === 1 ? "" : "s"}, shown with permission. Select a page to open it at full size.
              </p>
              <nav aria-label="Flyer pages" className="flex flex-wrap gap-2">
                {flyer.pages.map((page) => (
                  <a key={page.id} href={`#page-${page.number}`} className="rounded-md border px-2.5 py-1 text-sm tabular-nums hover:bg-muted">
                    {page.number}
                  </a>
                ))}
              </nav>
              <ol className="mx-auto grid w-full max-w-3xl gap-6">
                {flyer.pages.map((page) => (
                  <li key={page.id} id={`page-${page.number}`} className="scroll-mt-24">
                    <figure className="grid gap-2">
                      <a href={page.url} target="_blank" rel="noopener noreferrer">
                        {/* Re-encoded by the API; shown only while the source permits it. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={page.url}
                          alt={`Page ${page.number} of the ${flyer.retailer.name} ${flyer.title}`}
                          width={page.width}
                          height={page.height}
                          loading={page.number === 1 ? "eager" : "lazy"}
                          className="h-auto w-full rounded-lg border bg-white"
                        />
                        <span className="sr-only">(opens the page image in a new tab)</span>
                      </a>
                      <figcaption className="text-center text-xs text-muted-foreground">
                        Page {page.number} of {flyer.pages.length}
                      </figcaption>
                    </figure>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <EmptyState
              icon={FileTextIcon}
              title="Read this flyer on the retailer's website"
              description={`We show flyer pages only when the retailer allows it. Open the original to see every page of ${flyer.retailer.name}'s flyer.`}
              action={
                <Button asChild variant="outline">
                  <a href={flyer.flyerUrl} target="_blank" rel="noopener noreferrer nofollow">
                    Open the original flyer <ExternalLinkIcon aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </Button>
              }
            />
          )}
        </section>
      </div>
    </div>
  );
}

function FlyerSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-12 w-96 max-w-full" />
      <Skeleton className="h-10 w-56" />
      <Skeleton className="h-96 w-full" />
    </div>
  );
}
