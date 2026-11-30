import { Skeleton } from "@/components/ui/skeleton";

export function LocationPickerSkeleton() {
  return (
    <div className="grid gap-5" aria-busy="true" aria-label="Loading locations">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="grid gap-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-full" />
        </div>
      ))}
      <Skeleton className="h-11 w-full" />
    </div>
  );
}
