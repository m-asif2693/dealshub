/**
 * Structured data (schema.org JSON-LD) helpers for public pages.
 */

/** Serialises structured data for a `<script type="application/ld+json">` element. */
export function jsonLd(data: unknown): string {
  // Escape "<" so the JSON can never close the script element.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** schema.org BreadcrumbList for a page's breadcrumb trail (paths are made absolute). */
export function breadcrumbList(items: { name: string; path: string }[], base: URL): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: new URL(item.path, base).toString(),
    })),
  };
}

/**
 * schema.org Product with an AggregateOffer (lowest and highest current verified prices). Only
 * emitted when the product has offers priced per item; nothing is estimated.
 */
export function productWithOffers(
  product: { name: string; brand: string | null; description: string | null; path: string; imageUrl: string | null; gtin: string | null },
  offers: { lowPriceMinor: number; highPriceMinor: number; offerCount: number; currencyCode: string },
  base: URL,
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    url: new URL(product.path, base).toString(),
    ...(product.imageUrl ? { image: new URL(product.imageUrl, base).toString() } : {}),
    ...(product.brand ? { brand: { "@type": "Brand", name: product.brand } } : {}),
    ...(product.description ? { description: product.description } : {}),
    ...(product.gtin ? { gtin: product.gtin } : {}),
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: offers.currencyCode,
      lowPrice: (offers.lowPriceMinor / 100).toFixed(2),
      highPrice: (offers.highPriceMinor / 100).toFixed(2),
      offerCount: offers.offerCount,
    },
  };
}
