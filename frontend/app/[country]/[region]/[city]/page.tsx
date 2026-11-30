import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CityCategories } from "@/components/home/city-categories";
import { CityDeals } from "@/components/home/city-deals";
import { CityFlyers } from "@/components/home/city-flyers";
import { CityHero } from "@/components/home/city-hero";
import { CityStores } from "@/components/home/city-stores";
import { FeatureRoadmap } from "@/components/home/feature-roadmap";
import { TrustPrinciples } from "@/components/home/trust-principles";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { getLocationContext } from "@/services/server/location-service";

type CityPageProps = PageProps<"/[country]/[region]/[city]">;

export async function generateMetadata({ params }: CityPageProps): Promise<Metadata> {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  if (!location) {
    return { title: "Location not available", robots: { index: false, follow: false } };
  }
  const place = `${location.city.name}, ${location.region.name}`;
  const path = buildCityPath({ country: location.country.slug, region: location.region.slug, city: location.city.slug });
  const title = `Grocery Deals in ${place}`;
  const description = `Compare grocery prices and find verified weekly deals from supermarkets in ${place}. Prices in ${location.country.currencyCode}.`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { title, description, url: path, locale: location.country.defaultLocale.replace("-", "_") },
  };
}

/** City home page, e.g. /ca/ontario/toronto. */
export default function CityHomePage({ params }: CityPageProps) {
  return (
    <Suspense fallback={<CityHomeSkeleton />}>
      <CityHome params={params} />
    </Suspense>
  );
}

async function CityHome({ params }: { params: CityPageProps["params"] }) {
  const { country, region, city } = await params;
  const location = await getLocationContext(country, region, city);
  if (!location) notFound();

  return (
    <>
      <CityHero location={location} />
      <CityDeals location={location} />
      <CityFlyers location={location} />
      <CityCategories location={location} />
      <CityStores location={location} />
      <FeatureRoadmap />
      <TrustPrinciples />
    </>
  );
}

function CityHomeSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-16 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-12 w-full max-w-2xl" />
      <Skeleton className="h-6 w-full max-w-xl" />
      <Skeleton className="mt-10 h-48 w-full" />
    </div>
  );
}
