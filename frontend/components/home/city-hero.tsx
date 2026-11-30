import { CoinsIcon, MapPinIcon, TagsIcon } from "lucide-react";
import Link from "next/link";
import { SearchBox } from "@/components/search/search-box";
import { Button } from "@/components/ui/button";
import { buildCityPath } from "@/features/location/location-cookie";
import { SITE_DESCRIPTION, SITE_TAGLINE } from "@/lib/site";
import type { LocationContext } from "@/types/location";

/** Hero for a city's home page: search and a way into the city's deals. */
export function CityHero({ location }: { location: LocationContext }) {
  const { city, region, country } = location;
  const slugs = { country: country.slug, region: region.slug, city: city.slug };
  const cityPath = buildCityPath(slugs);
  return (
    <section className="border-b bg-linear-to-b from-accent/70 via-background to-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-primary">
          <MapPinIcon className="size-4" aria-hidden />
          {city.name}, {region.name}
        </p>
        <h1 className="mt-3 max-w-3xl text-4xl font-bold tracking-tight text-balance sm:text-5xl">{SITE_TAGLINE}</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{SITE_DESCRIPTION}</p>
        <div className="mt-8 grid max-w-2xl gap-3">
          <SearchBox searchPath={`${cityPath}/search`} location={slugs} variant="hero" />
          <div>
            <Button asChild variant="outline" size="lg">
              <Link href={`${cityPath}/deals`}>
                <TagsIcon aria-hidden /> Explore deals in {city.name}
              </Link>
            </Button>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <CoinsIcon className="size-4 text-primary" aria-hidden />
            Prices in {country.currencyCode === "CAD" ? "Canadian dollars" : "US dollars"} ({country.currencyCode})
          </span>
          <Link href="/location" prefetch={false} className="font-medium text-primary underline-offset-4 hover:underline">
            Not in {city.name}? Change location
          </Link>
        </div>
      </div>
    </section>
  );
}
