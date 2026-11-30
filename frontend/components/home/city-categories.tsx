import { LayoutGridIcon } from "lucide-react";
import Link from "next/link";
import { CategoryCard } from "@/components/catalogue/category-card";
import { EmptyState } from "@/components/common/empty-state";
import { Section } from "@/components/common/section";
import { Button } from "@/components/ui/button";
import { buildCityPath } from "@/features/location/location-cookie";
import { getCategoriesForCity } from "@/services/server/catalogue-service";
import type { LocationContext } from "@/types/location";

/** "Grocery categories" on a city's home page (spec 9.5): only categories that have products. */
export async function CityCategories({ location }: { location: LocationContext }) {
  const cityPath = buildCityPath({ country: location.country.slug, region: location.region.slug, city: location.city.slug });
  const categories = (await getCategoriesForCity(location.country.slug, location.region.slug, location.city.slug)).filter(
    (category) => category.productCount > 0,
  );

  return (
    <Section title="Shop by category" description="Grocery products in our catalogue, grouped the way you shop.">
      {categories.length === 0 ? (
        <EmptyState
          icon={LayoutGridIcon}
          title="The product catalogue is being built"
          description="Products are added as we confirm their details. Categories appear here once they have products."
        />
      ) : (
        <div className="grid gap-6">
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {categories.map((category) => (
              <li key={category.id}>
                <CategoryCard category={category} />
              </li>
            ))}
          </ul>
          <div>
            <Button asChild variant="outline">
              <Link href={`${cityPath}/categories`}>All categories</Link>
            </Button>
          </div>
        </div>
      )}
    </Section>
  );
}
