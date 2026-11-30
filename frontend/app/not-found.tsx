import { SearchXIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/common/empty-state";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: false },
};

/** Global 404, also used by proxy.ts for locations that are not available. */
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-16 sm:px-6">
        <EmptyState
          icon={SearchXIcon}
          title="We couldn't find that page"
          description="The link may be incorrect, or DealsHub may not cover this location yet. We're launching city by city."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button asChild>
                <Link href="/location">Choose a location</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/">Go to the home page</Link>
              </Button>
            </div>
          }
        />
      </main>
      <SiteFooter />
    </>
  );
}
