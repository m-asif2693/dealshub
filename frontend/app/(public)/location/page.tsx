import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { SectionErrorBoundary } from "@/components/common/section-error-boundary";
import { LocationPicker } from "@/components/location/location-picker";
import { LocationPickerSkeleton } from "@/components/location/location-picker-skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { LOCATION_COOKIE, parseLocationCookie } from "@/features/location/location-cookie";
import { getLocationPickerDefaults } from "@/features/location/picker-defaults";
import { getAvailableCountries } from "@/services/server/location-service";

export const metadata: Metadata = {
  title: "Choose your location",
  description: "Choose your country, province or state, and city to see local grocery deals.",
  robots: { index: false, follow: true },
};

export default function ChooseLocationPage() {
  return (
    <div className="mx-auto w-full max-w-xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight">Choose your location</h1>
      <p className="mt-2 text-muted-foreground">
        Deals, stores and prices are shown for the city you choose. You can change it at any time.
      </p>
      <Card className="mt-8">
        <CardContent>
          <SectionErrorBoundary
            title="Locations are temporarily unavailable"
            description="We couldn't load the list of locations. Please try again in a moment."
          >
            <Suspense fallback={<LocationPickerSkeleton />}>
              <SavedLocationPicker />
            </Suspense>
          </SectionErrorBoundary>
        </CardContent>
      </Card>
    </div>
  );
}

async function SavedLocationPicker() {
  const saved = parseLocationCookie((await cookies()).get(LOCATION_COOKIE)?.value);
  const countries = await getAvailableCountries();
  if (countries.length === 0) {
    return <EmptyState title="No locations are available yet" description="Please check back soon." />;
  }
  const defaults = await getLocationPickerDefaults(countries, saved);
  return <LocationPicker countries={countries} submitLabel="Save location" {...defaults} />;
}
