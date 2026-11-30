import { MapPinIcon } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { buildCityPath } from "@/features/location/location-cookie";
import { getLocationTree } from "@/services/server/location-service";

/**
 * Crawlable links to every available city (good for SEO and for visitors who prefer links
 * over the form). Rendered at request time so the build never depends on the API.
 */
export async function AvailableCities() {
  await connection();
  const tree = await getLocationTree();
  const cities = tree.flatMap((country) =>
    country.regions.flatMap((region) => region.cities.map((city) => ({ city, region }))),
  );
  if (cities.length === 0) return null;

  return (
    <div className="mt-8">
      <h2 className="text-sm font-medium text-muted-foreground">Now available in</h2>
      <ul className="mt-2 flex flex-wrap gap-2">
        {cities.map(({ city, region }) => (
          <li key={city.id}>
            <Link
              href={buildCityPath({ country: city.countrySlug, region: city.regionSlug, city: city.slug })}
              className="inline-flex items-center gap-1.5 rounded-full border bg-background px-3 py-1.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <MapPinIcon className="size-3.5 text-primary" aria-hidden />
              {city.name}, {region.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
