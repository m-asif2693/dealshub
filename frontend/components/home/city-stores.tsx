import { StoreIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { Section } from "@/components/common/section";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { Button } from "@/components/ui/button";
import { buildCityPath } from "@/features/location/location-cookie";
import { getRetailersForCity } from "@/services/server/store-service";
import type { LocationContext } from "@/types/location";

/** "Popular stores" on a city's home page: retailers with stores in the city (spec 9.4). */
export async function CityStores({ location }: { location: LocationContext }) {
  const cityPath = buildCityPath({ country: location.country.slug, region: location.region.slug, city: location.city.slug });
  const retailers = await getRetailersForCity(location.country.slug, location.region.slug, location.city.slug);

  return (
    <Section title={`Grocery stores in ${location.city.name}`} description="Supermarkets and their branches listed on DealsHub.">
      {retailers.length === 0 ? (
        <EmptyState
          icon={StoreIcon}
          title={`No stores listed in ${location.city.name} yet`}
          description="Stores are added as we confirm their details with each retailer."
        />
      ) : (
        <div className="grid gap-6">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {retailers.map((retailer) => (
              <li key={retailer.id}>
                <Link
                  href={`${cityPath}/stores#retailer-${retailer.slug}`}
                  className="flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <RetailerMark name={retailer.name} logoUrl={retailer.logoUrl} />
                  <span>
                    <span className="block font-medium">{retailer.name}</span>
                    <span className="text-sm text-muted-foreground">
                      {retailer.storeCount} store{retailer.storeCount === 1 ? "" : "s"}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div>
            <Button asChild variant="outline">
              <Link href={`${cityPath}/stores`}>See all stores in {location.city.name}</Link>
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}
