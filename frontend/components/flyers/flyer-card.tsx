import { ExternalLinkIcon, NewspaperIcon } from "lucide-react";
import Link from "next/link";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { Badge } from "@/components/ui/badge";
import { formatDateRange } from "@/lib/format";
import type { Flyer } from "@/types/flyers";

/** "Valid Nov 20 – Nov 26", "Starts Nov 27", "Ended Nov 19" - always the dates as printed. */
export function flyerValidity(flyer: Pick<Flyer, "timing" | "startDate" | "expiryDate">): string {
  const range = formatDateRange(flyer.startDate, flyer.expiryDate);
  if (flyer.timing === "upcoming") return `Upcoming: ${range}`;
  if (flyer.timing === "expired") return `Ended: ${range}`;
  return `Valid ${range}`;
}

/**
 * A flyer in a listing: retailer, title, printed dates and where it applies. The cover is shown
 * only when the flyer's source permits it; otherwise a neutral tile (never a copied image).
 */
export function FlyerCard({ flyer }: { flyer: Flyer }) {
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-xl border bg-card">
      {/* The title below is the card's link for keyboard and screen-reader users; the cover repeats it for pointers. */}
      <Link href={flyer.path} className="block" tabIndex={-1} aria-hidden>
        {flyer.cover ? (
          // Pages are re-encoded by the API and shown only with the source's permission.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={flyer.cover.thumbnailUrl}
            alt=""
            width={flyer.cover.thumbnailWidth}
            height={flyer.cover.thumbnailHeight}
            loading="lazy"
            className="aspect-[3/4] w-full bg-white object-cover object-top"
          />
        ) : (
          <div className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-3 bg-muted p-4 text-center text-muted-foreground">
            <RetailerMark name={flyer.retailer.name} logoUrl={flyer.retailer.logoUrl} className="size-16" />
            <NewspaperIcon className="size-6" aria-hidden />
          </div>
        )}
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground">{flyer.retailer.name}</span>
          {flyer.timing === "upcoming" ? <Badge variant="outline">Upcoming</Badge> : null}
          {flyer.timing === "expired" ? <Badge variant="secondary">Ended</Badge> : null}
        </div>
        <h3 className="font-semibold leading-snug">
          <Link href={flyer.path} className="underline-offset-4 hover:underline">
            {flyer.title}
          </Link>
        </h3>
        <p className="text-sm">{flyerValidity(flyer)}</p>
        <p className="text-xs text-muted-foreground">{flyer.placeLabel}</p>
        <a
          href={flyer.flyerUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="mt-auto inline-flex items-center gap-1 pt-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          Original flyer <ExternalLinkIcon className="size-3.5" aria-hidden />
          <span className="sr-only">at {flyer.retailer.name} (opens in a new tab)</span>
        </a>
      </div>
    </article>
  );
}

export function FlyerGrid({ flyers }: { flyers: Flyer[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {flyers.map((flyer) => (
        <li key={flyer.id}>
          <FlyerCard flyer={flyer} />
        </li>
      ))}
    </ul>
  );
}
