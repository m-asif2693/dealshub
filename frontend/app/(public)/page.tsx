import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { SectionErrorBoundary } from "@/components/common/section-error-boundary";
import { AvailableCities } from "@/components/home/available-cities";
import { FeatureRoadmap } from "@/components/home/feature-roadmap";
import { TrustPrinciples } from "@/components/home/trust-principles";
import { LocationPicker } from "@/components/location/location-picker";
import { LocationPickerSkeleton } from "@/components/location/location-picker-skeleton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getLocationPickerDefaults } from "@/features/location/picker-defaults";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE } from "@/lib/site";
import { getAvailableCountries } from "@/services/server/location-service";

export const metadata: Metadata = {
  title: { absolute: `${SITE_NAME} - ${SITE_TAGLINE}` },
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
};

/**
 * Landing page for first-time visitors (returning visitors are redirected to their city by
 * proxy.ts). The static shell is prerendered; location data streams in at request time.
 */
export default function LandingPage() {
  return (
    <>
      <section className="border-b bg-linear-to-b from-accent/70 via-background to-background">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1.15fr_1fr] lg:items-center lg:py-20">
          <div>
            <p className="text-sm font-semibold tracking-wide text-primary uppercase">Grocery deals &amp; price comparison</p>
            <h1 className="mt-3 text-4xl font-bold tracking-tight text-balance sm:text-5xl">{SITE_TAGLINE}</h1>
            <p className="mt-4 max-w-xl text-lg text-muted-foreground">{SITE_DESCRIPTION}</p>
            <Suspense fallback={null}>
              <AvailableCities />
            </Suspense>
          </div>

          <Card id="choose-location" className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-xl">Choose your location</CardTitle>
              <CardDescription>We&apos;ll show grocery deals and stores for your city.</CardDescription>
            </CardHeader>
            <CardContent>
              <SectionErrorBoundary
                title="Locations are temporarily unavailable"
                description="We couldn't load the list of locations. Please try again in a moment."
              >
                <Suspense fallback={<LocationPickerSkeleton />}>
                  <LandingLocationPicker />
                </Suspense>
              </SectionErrorBoundary>
            </CardContent>
          </Card>
        </div>
      </section>

      <FeatureRoadmap />
      <TrustPrinciples />
    </>
  );
}

async function LandingLocationPicker() {
  // Request-time only: the build must never depend on the API being reachable.
  await connection();
  const countries = await getAvailableCountries();
  if (countries.length === 0) {
    return (
      <EmptyState
        title="No locations are available yet"
        description="We're preparing our first cities. Please check back soon."
      />
    );
  }
  const defaults = await getLocationPickerDefaults(countries, null);
  return <LocationPicker countries={countries} {...defaults} />;
}
