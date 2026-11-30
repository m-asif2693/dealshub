import { ArrowDownIcon, BadgeCheckIcon } from "lucide-react";
import Link from "next/link";
import { expiryLabel } from "@/components/deals/deal-card";
import { PriceTag } from "@/components/deals/price-tag";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney, formatShortDate, formatUnitPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Deal, ProductOffers } from "@/types/deals";

function OfferRows({ offers, lowestId, caption }: { offers: Deal[]; lowestId: string | null; caption: string }) {
  return (
    <Table>
      <TableCaption className="sr-only">{caption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Where</TableHead>
          <TableHead>Price</TableHead>
          <TableHead className="hidden sm:table-cell">Unit price</TableHead>
          <TableHead className="hidden sm:table-cell">Valid</TableHead>
          <TableHead className="hidden sm:table-cell">Verified</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {offers.map((offer) => {
          const lowest = offer.id === lowestId;
          return (
            <TableRow key={offer.id} className={cn("align-top", lowest && "bg-accent/60 hover:bg-accent/70")}>
              <TableCell className="min-w-44 whitespace-normal">
                <div className="flex items-start gap-2">
                  <RetailerMark name={offer.retailer.name} logoUrl={offer.retailer.logoUrl} className="size-8 rounded-md text-[0.65rem]" />
                  <div className="grid gap-0.5">
                    <span className="font-medium">{offer.retailer.name}</span>
                    {offer.store ? (
                      <Link href={offer.store.path} className="text-sm text-primary underline-offset-4 hover:underline">
                        {offer.store.name}
                      </Link>
                    ) : (
                      <span className="text-sm text-muted-foreground">{offer.placeLabel}</span>
                    )}
                    {offer.title ? <span className="text-xs text-muted-foreground">{offer.title}</span> : null}
                    {lowest ? (
                      <Badge variant="outline" className="mt-1 w-fit gap-1 border-primary/40 text-primary">
                        <ArrowDownIcon aria-hidden /> Lowest price
                      </Badge>
                    ) : null}
                  </div>
                </div>
              </TableCell>
              <TableCell className="min-w-40 whitespace-normal">
                <PriceTag deal={offer} showUnitPrice={false} />
                {/* Phones: the three columns on the right, under the price. */}
                <p className="mt-1 text-xs text-muted-foreground sm:hidden">
                  {[
                    offer.unitPrice ? formatUnitPrice(offer.unitPrice, offer.currencyCode) : null,
                    expiryLabel(offer),
                    offer.lastVerifiedAt ? `Verified ${formatShortDate(offer.lastVerifiedAt, offer.timezone)}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </TableCell>
              <TableCell className="hidden tabular-nums sm:table-cell">
                {offer.unitPrice ? formatUnitPrice(offer.unitPrice, offer.currencyCode) : <span className="text-muted-foreground">Not available</span>}
              </TableCell>
              <TableCell className="hidden sm:table-cell">{expiryLabel(offer)}</TableCell>
              <TableCell className="hidden sm:table-cell">
                {offer.lastVerifiedAt ? (
                  <span className="inline-flex items-center gap-1">
                    <BadgeCheckIcon className="size-4 text-primary" aria-hidden />
                    {formatShortDate(offer.lastVerifiedAt, offer.timezone)}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Not stated</span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * Current offers for a product in a city (spec 12.1): cheapest first, the lowest verified price
 * and the spread between stores. Member-only prices are listed apart and never count as the
 * lowest price (OPEN_QUESTIONS #7). By-weight offers are compared per kg.
 */
export function OffersTable({ offers, productName, cityName }: { offers: ProductOffers; productName: string; cityName: string }) {
  const per = offers.comparedPer === "kg" ? "/kg" : "";
  const lowest = offers.lowest ? offers.offers.find((offer) => offer.id === offers.lowest!.dealId) : undefined;
  return (
    <div className="grid gap-5">
      {offers.lowest && lowest ? (
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border bg-accent/40 p-3">
            <dt className="text-xs font-medium text-muted-foreground uppercase">Lowest verified price</dt>
            <dd className="mt-1">
              <span className="text-2xl font-bold">
                {formatMoney(offers.lowest.comparablePriceMinor, offers.currencyCode)}
                {per}
              </span>
              <span className="block text-sm text-muted-foreground">
                {lowest.retailer.name}
                {lowest.store ? `, ${lowest.store.name}` : ""}
              </span>
            </dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs font-medium text-muted-foreground uppercase">Offers in {cityName}</dt>
            <dd className="mt-1 text-2xl font-bold">{offers.offers.length}</dd>
          </div>
          <div className="rounded-lg border p-3">
            <dt className="text-xs font-medium text-muted-foreground uppercase">Price spread</dt>
            <dd className="mt-1">
              {offers.spreadMinor !== null ? (
                <>
                  <span className="text-2xl font-bold">
                    {formatMoney(offers.spreadMinor, offers.currencyCode)}
                    {per}
                  </span>
                  <span className="block text-sm text-muted-foreground">between the lowest and highest price</span>
                </>
              ) : (
                <span className="text-sm text-muted-foreground">Needs two or more offers</span>
              )}
            </dd>
          </div>
        </dl>
      ) : null}

      {offers.offers.length > 0 ? (
        <OfferRows offers={offers.offers} lowestId={offers.lowest?.dealId ?? null} caption={`Current prices for ${productName} in ${cityName}, cheapest first`} />
      ) : null}

      {offers.memberOffers.length > 0 ? (
        <section aria-labelledby="member-prices" className="grid gap-2">
          <h3 id="member-prices" className="font-semibold">
            Member prices
          </h3>
          <p className="text-sm text-muted-foreground">
            Only for members of a retailer&apos;s program, so they are not counted as the lowest price. Conditions are shown with
            each price.
          </p>
          <OfferRows offers={offers.memberOffers} lowestId={null} caption={`Member prices for ${productName} in ${cityName}`} />
        </section>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Prices are before tax, in {offers.currencyCode}
        {offers.comparedPer === "kg" ? "; by-weight prices are compared per kg" : ""}. Offers can change; check with the store
        before you go.
      </p>
    </div>
  );
}
