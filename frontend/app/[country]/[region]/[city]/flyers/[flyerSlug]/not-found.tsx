"use client";

import { NewspaperIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";

/** A flyer that ended, was withdrawn or never existed: back to the city's current flyers. */
export default function FlyerNotFound() {
  const pathname = usePathname();
  const flyersPath = pathname.replace(/\/[^/]+\/?$/, "") || "/";
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-16 sm:px-6">
      <EmptyState
        icon={NewspaperIcon}
        title="This flyer is no longer available"
        description="It may have ended or been replaced by the retailer. See the current flyers instead."
        action={
          <Button asChild>
            <Link href={flyersPath}>Current flyers</Link>
          </Button>
        }
      />
    </div>
  );
}
