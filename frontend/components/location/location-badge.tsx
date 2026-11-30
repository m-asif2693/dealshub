import { MapPinIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { LocationContext } from "@/types/location";

/** Current location shown in the header, with a link to change it. */
export function LocationBadge({ location }: { location: LocationContext }) {
  return (
    <div className="flex items-center gap-1.5 text-sm">
      <MapPinIcon className="size-4 shrink-0 text-primary" aria-hidden />
      <span className="font-medium">
        <span className="sr-only">Current location: </span>
        {location.city.name}, {location.region.code}
      </span>
      <Button asChild variant="ghost" size="sm" className="text-primary">
        <Link href="/location" prefetch={false}>
          Change<span className="sr-only"> location</span>
        </Link>
      </Button>
    </div>
  );
}

export function LocationBadgeSkeleton() {
  return <Skeleton className="h-5 w-36" aria-label="Loading location" />;
}
