import { TagsIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { Section } from "@/components/common/section";
import { DealCard } from "@/components/deals/deal-card";
import { Button } from "@/components/ui/button";
import { buildCityPath } from "@/features/location/location-cookie";
import { getDealCollection } from "@/services/server/deal-service";
import type { Deal } from "@/types/deals";
import type { LocationContext } from "@/types/location";

export function DealGrid({ deals, upcoming = false, narrow = false }: { deals: Deal[]; upcoming?: boolean; narrow?: boolean }) {
  return (
    <ul className={narrow ? "grid grid-cols-2 gap-3 lg:grid-cols-3" : "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"}>
      {deals.map((deal) => (
        <li key={deal.id}>
          <DealCard deal={deal} upcoming={upcoming} />
        </li>
      ))}
    </ul>
  );
}

/** Keeps each deal in the first section that lists it. */
function distinct(lists: Deal[][]): Deal[][] {
  const seen = new Set<string>();
  return lists.map((list) =>
    list.filter((deal) => {
      if (seen.has(deal.id)) return false;
      seen.add(deal.id);
      return true;
    }),
  );
}

/**
 * Deal sections of a city's home page (spec 9.3, 9.7, 9.8): featured (biggest savings, member
 * prices excluded), ending soon and recently added. Sections with nothing to show are left out;
 * with no live deals at all, one honest empty state is shown.
 */
export async function CityDeals({ location }: { location: LocationContext }) {
  const { country, region, city } = { country: location.country.slug, region: location.region.slug, city: location.city.slug };
  const cityPath = buildCityPath({ country, region, city });
  const [featured, endingSoon, recent] = distinct(
    await Promise.all([
      getDealCollection(country, region, city, "featured"),
      getDealCollection(country, region, city, "expiring-soon"),
      getDealCollection(country, region, city, "recent"),
    ]),
  ) as [Deal[], Deal[], Deal[]];

  if (featured.length === 0 && endingSoon.length === 0 && recent.length === 0) {
    return (
      <Section title={`Deals in ${location.city.name}`} description="Verified offers from grocery stores in your city.">
        <EmptyState
          icon={TagsIcon}
          title={`No verified deals in ${location.city.name} right now`}
          description={
            <>
              We only publish offers we can verify from authorized sources, and we never fill this page with sample prices.
              Verified deals will appear here as soon as they are available.
            </>
          }
        />
      </Section>
    );
  }

  const sections = [
    { key: "featured", title: `Featured deals in ${location.city.name}`, description: "The biggest verified savings right now.", deals: featured },
    { key: "ending-soon", title: "Ending soon", description: "Offers in their last days. Dates are the store's own.", deals: endingSoon },
    { key: "recent", title: "Recently added", description: "The newest verified offers.", deals: recent },
  ].filter((section) => section.deals.length > 0);
  return (
    <>
      {sections.map((section, index) => (
        <Section key={section.key} title={section.title} description={section.description}>
          <div className="grid gap-6">
            <DealGrid deals={section.deals} />
            {index === 0 ? (
              <div>
                <Button asChild variant="outline">
                  <Link href={`${cityPath}/deals`}>See all deals in {location.city.name}</Link>
                </Button>
              </div>
            ) : null}
          </div>
        </Section>
      ))}
    </>
  );
}
