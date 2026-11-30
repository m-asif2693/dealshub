import { ScaleIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ProductImage } from "@/components/catalogue/product-image";
import { EmptyState } from "@/components/common/empty-state";
import { PriceTag } from "@/components/deals/price-tag";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { formatCalendarDate, formatUnitPrice } from "@/lib/format";
import { getLocationContext } from "@/services/server/location-service";
import { getComparison } from "@/services/server/shopper-service";

type Props = PageProps<"/[country]/[region]/[city]/compare">;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const metadata: Metadata = {
  title: "Compare products",
  // Comparisons are visitor choices, not pages for search results.
  robots: { index: false, follow: true },
};

function parseSlugs(value: string | string[] | undefined): string[] {
  const raw = Array.isArray(value) ? value[0] : value;
  return [...new Set((raw ?? "").split(",").map((slug) => slug.trim()).filter((slug) => SLUG.test(slug) && slug.length <= 120))].slice(0, 4);
}

/** Up to four products side by side, with unit prices compared only between like units (spec 13). */
export default function ComparePage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-10 h-96 w-full max-w-6xl" />}>
      <Comparison params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Comparison({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ country, region, city }, query] = await Promise.all([params, searchParams]);
  const location = await getLocationContext(country, region, city);
  if (!location) notFound();
  const slugs = parseSlugs(query.products);
  const comparison = slugs.length > 0 ? await getComparison(country, region, city, slugs) : null;
  const cityPath = buildCityPath({ country, region, city });
  const without = (slug: string) => {
    const rest = slugs.filter((item) => item !== slug);
    return rest.length > 0 ? `${cityPath}/compare?products=${rest.join(",")}` : `${cityPath}/compare`;
  };
  const rows = comparison?.products ?? [];
  const multipleGroups = new Set(rows.map((row) => row.unitGroup).filter(Boolean)).size > 1;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link href={cityPath} className="underline-offset-4 hover:underline">
          {location.city.name}
        </Link>{" "}
        / <span aria-current="page">Compare</span>
      </nav>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Compare products</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        The cheapest current verified offer for each product in {location.city.name}, with its unit price. Unit prices are compared only between
        products measured the same way (by weight, volume or count); the first product is your reference and the others are alternatives, not
        the same product.
      </p>

      <div className="mt-8">
        {rows.length === 0 ? (
          <EmptyState
            icon={ScaleIcon}
            title={slugs.length === 0 ? "Nothing to compare yet" : "These products aren't sold here"}
            description="Use “Compare” on up to four product pages, then open the comparison from there."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full min-w-[40rem] text-sm">
              <caption className="sr-only">Products compared in {location.city.name}</caption>
              <thead>
                <tr className="border-b align-top">
                  <th scope="row" className="w-36 p-3 text-left font-medium text-muted-foreground">
                    Product
                  </th>
                  {rows.map((row) => (
                    <th key={row.product.id} scope="col" className="p-3 text-left font-normal">
                      <div className="grid gap-2">
                        <ProductImage image={row.product.image} alt="" fallbackIcon={(row.product.subcategory ?? row.product.category).icon} className="size-20" />
                        <Link href={row.product.path} className="font-semibold underline-offset-4 hover:underline">
                          {row.product.displayName}
                        </Link>
                        <span>{row.role === "reference" ? <Badge>Reference</Badge> : <Badge variant="outline">Alternative</Badge>}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b align-top">
                  <th scope="row" className="p-3 text-left font-medium text-muted-foreground">
                    Size
                  </th>
                  {rows.map((row) => (
                    <td key={row.product.id} className="p-3">
                      {row.size?.display ?? (row.product.soldBy === "weight" ? "Sold by weight" : "Not stated")}
                    </td>
                  ))}
                </tr>
                <tr className="border-b align-top">
                  <th scope="row" className="p-3 text-left font-medium text-muted-foreground">
                    Best price
                  </th>
                  {rows.map((row) => (
                    <td key={row.product.id} className="p-3">
                      {row.bestOffer ? <PriceTag deal={row.bestOffer} showUnitPrice={false} /> : <span className="text-muted-foreground">No verified offer now</span>}
                    </td>
                  ))}
                </tr>
                <tr className="border-b align-top">
                  <th scope="row" className="p-3 text-left font-medium text-muted-foreground">
                    Unit price
                  </th>
                  {rows.map((row) => (
                    <td key={row.product.id} className="p-3">
                      {row.bestOffer?.unitPrice ? (
                        <span className="grid gap-1">
                          <span className="font-medium">{formatUnitPrice(row.bestOffer.unitPrice, comparison!.currencyCode)}</span>
                          {row.cheapestPerUnit ? <Badge className="w-fit">Lowest per {row.unitGroup}</Badge> : null}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">Not available</span>
                      )}
                    </td>
                  ))}
                </tr>
                <tr className="border-b align-top">
                  <th scope="row" className="p-3 text-left font-medium text-muted-foreground">
                    Where
                  </th>
                  {rows.map((row) => (
                    <td key={row.product.id} className="p-3">
                      {row.bestOffer ? (
                        <>
                          {row.bestOffer.retailer.name}
                          <span className="block text-xs text-muted-foreground">{row.bestOffer.placeLabel}</span>
                          {row.offerCount > 1 ? <span className="block text-xs text-muted-foreground">{row.offerCount} offers in total</span> : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                  ))}
                </tr>
                <tr className="border-b align-top">
                  <th scope="row" className="p-3 text-left font-medium text-muted-foreground">
                    Ends
                  </th>
                  {rows.map((row) => (
                    <td key={row.product.id} className="p-3">
                      {row.bestOffer ? (row.bestOffer.expiryDate ? formatCalendarDate(row.bestOffer.expiryDate) : "Not stated") : "—"}
                    </td>
                  ))}
                </tr>
                <tr className="align-top">
                  <th scope="row" className="p-3 text-left font-medium text-muted-foreground">
                    <span className="sr-only">Remove</span>
                  </th>
                  {rows.map((row) => (
                    <td key={row.product.id} className="p-3">
                      <Link href={without(row.product.slug)} className="text-sm text-primary underline-offset-4 hover:underline">
                        Remove from comparison
                      </Link>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {multipleGroups ? (
          <p className="mt-3 text-sm text-muted-foreground">Some products are measured differently (weight, volume or count): their unit prices aren&apos;t compared with each other.</p>
        ) : null}
        {comparison && comparison.missingSlugs.length > 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {comparison.missingSlugs.length} product{comparison.missingSlugs.length === 1 ? " isn't" : "s aren't"} sold in {location.city.name} and {comparison.missingSlugs.length === 1 ? "was" : "were"} left out.
          </p>
        ) : null}
      </div>
    </div>
  );
}
