import Link from "next/link";
import { ProductImage } from "@/components/catalogue/product-image";
import { PriceTag } from "@/components/deals/price-tag";
import type { SearchResult } from "@/types/deals";

/** A product in search results with its cheapest current offer (member prices are not counted). */
export function ProductResult({ item }: { item: SearchResult["products"][number] }) {
  const { product, bestOffer, offerCount } = item;
  return (
    <article className="flex gap-4 rounded-xl border bg-card p-3">
      <Link href={product.path} className="w-20 shrink-0 sm:w-24" tabIndex={-1} aria-hidden>
        <ProductImage image={product.image} alt="" fallbackIcon={(product.subcategory ?? product.category).icon} />
      </Link>
      <div className="grid min-w-0 flex-1 content-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-4">
        <div className="min-w-0">
          {product.brand ? <p className="text-xs font-medium text-muted-foreground uppercase">{product.brand}</p> : null}
          <h2 className="font-medium leading-snug">
            <Link href={product.path} className="underline-offset-4 hover:underline">
              {product.name}
            </Link>
          </h2>
          <p className="text-sm text-muted-foreground">
            {product.size?.display ?? (product.soldBy === "weight" ? "Sold by weight" : "Sold by the piece")} · {product.category.name}
          </p>
        </div>
        <div className="text-sm sm:text-right">
          {bestOffer ? (
            <>
              <PriceTag deal={bestOffer} className="sm:justify-items-end" />
              <p className="mt-1 text-muted-foreground">
                at {bestOffer.retailer.name}
                {bestOffer.store ? `, ${bestOffer.store.name}` : ""}
              </p>
              {offerCount > 1 ? (
                <Link href={product.path} className="font-medium text-primary underline-offset-4 hover:underline">
                  Compare {offerCount} offers
                </Link>
              ) : null}
            </>
          ) : (
            <p className="text-muted-foreground">No current verified offers</p>
          )}
        </div>
      </div>
    </article>
  );
}
