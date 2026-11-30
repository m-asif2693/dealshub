import { NewspaperIcon } from "lucide-react";
import Link from "next/link";
import { Section } from "@/components/common/section";
import { FlyerGrid } from "@/components/flyers/flyer-card";
import { Button } from "@/components/ui/button";
import { buildCityPath } from "@/features/location/location-cookie";
import { getFlyers } from "@/services/server/flyer-service";
import type { LocationContext } from "@/types/location";

/** "This week's flyers" on a city's home page; left out when there is none. */
export async function CityFlyers({ location }: { location: LocationContext }) {
  const cityPath = buildCityPath({ country: location.country.slug, region: location.region.slug, city: location.city.slug });
  const flyers = await getFlyers(location.country.slug, location.region.slug, location.city.slug, { timing: "current", pageSize: 4 });
  if (!flyers || flyers.items.length === 0) return null;
  return (
    <Section title="This week's flyers" description={`Current grocery flyers in ${location.city.name}, with a link to each retailer's original.`}>
      <div className="grid gap-6">
        <FlyerGrid flyers={flyers.items} />
        <div>
          <Button asChild variant="outline">
            <Link href={`${cityPath}/flyers`}>
              <NewspaperIcon aria-hidden /> All flyers in {location.city.name}
            </Link>
          </Button>
        </div>
      </div>
    </Section>
  );
}
