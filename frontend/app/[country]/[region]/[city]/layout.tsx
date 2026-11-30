import Link from "next/link";
import { Suspense } from "react";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { LocationBadge, LocationBadgeSkeleton } from "@/components/location/location-badge";
import { SearchBox } from "@/components/search/search-box";
import { buildCityPath } from "@/features/location/location-cookie";
import { getLocationContext } from "@/services/server/location-service";

type CityParams = LayoutProps<"/[country]/[region]/[city]">["params"];

/**
 * Shell for every location-scoped page (/ca/ontario/toronto/...). The layout never awaits
 * params itself, so its static parts are prerendered; the city-specific header streams in.
 */
export default function CityLayout({ children, params }: LayoutProps<"/[country]/[region]/[city]">) {
  return (
    <>
      <SiteHeader
        navSlot={
          <Suspense fallback={null}>
            <CityNav params={params} />
          </Suspense>
        }
        locationSlot={
          <Suspense fallback={<LocationBadgeSkeleton />}>
            <HeaderLocation params={params} />
          </Suspense>
        }
        searchSlot={
          <Suspense fallback={null}>
            <HeaderSearch params={params} />
          </Suspense>
        }
      />
      <main id="main" className="flex flex-1 flex-col">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}

async function HeaderLocation({ params }: { params: CityParams }) {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  return location ? <LocationBadge location={location} /> : null;
}

async function HeaderSearch({ params }: { params: CityParams }) {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  if (!location) return null;
  const slugs = { country: location.country.slug, region: location.region.slug, city: location.city.slug };
  return <SearchBox searchPath={`${buildCityPath(slugs)}/search`} location={slugs} />;
}

/** Sections of the current city that exist so far. */
async function CityNav({ params }: { params: CityParams }) {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  if (!location) return null;
  const cityPath = buildCityPath({ country: location.country.slug, region: location.region.slug, city: location.city.slug });
  const linkClass =
    "rounded-md px-2 py-1.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";
  return (
    <nav aria-label="Main" className="flex items-center gap-1">
      <Link href={`${cityPath}/deals`} className={linkClass}>
        Deals
      </Link>
      <Link href={`${cityPath}/flyers`} className={linkClass}>
        Flyers
      </Link>
      <Link href={`${cityPath}/categories`} className={linkClass}>
        Categories
      </Link>
      <Link href={`${cityPath}/stores`} className={linkClass}>
        Stores
      </Link>
    </nav>
  );
}
