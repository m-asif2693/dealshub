import { MapPinOffIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";

export default function LocationNotFound() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
      <EmptyState
        icon={MapPinOffIcon}
        title="This location isn't available yet"
        description="DealsHub is launching city by city. Choose one of the locations we currently cover."
        action={
          <Button asChild>
            <Link href="/location">Choose a location</Link>
          </Button>
        }
      />
    </div>
  );
}
