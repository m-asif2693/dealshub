import { HistoryIcon, StoreIcon, TagsIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import { ProductImage } from "@/components/catalogue/product-image";
import { EmptyState } from "@/components/common/empty-state";
import { ProductShopperPanel } from "@/components/shopper/shopper-panels";
import { OffersTable } from "@/components/deals/offers-table";
import { PriceHistoryChart } from "@/components/deals/price-history-chart";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { buildCityPath } from "@/features/location/location-cookie";
import { formatMoney } from "@/lib/format";
import { breadcrumbList, jsonLd, productWithOffers } from "@/lib/json-ld";
import { siteUrl } from "@/lib/server-env";
import { getProduct } from "@/services/server/catalogue-service";
import { getPriceHistory, getProductOffers } from "@/services/server/deal-service";
import { getLocationContext } from "@/services/server/location-service";
import type { Product } from "@/types/catalogue";

type Props = PageProps<"/[country]/[region]/[city]/products/[productSlug]">;

function sizeLine(product: Product): string {
  if (product.size) {
    const net = product.size.net;
    const label = net.unit === "g" ? "net weight" : net.unit === "ml" ? "volume" : "count";
    return product.size.display === net.display ? product.size.display : `${product.size.display} (${label} ${net.display})`;
  }
  return product.soldBy === "weight" ? "Sold by weight" : "Sold by the piece";
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { country, region, city, productSlug } = await params;
  const [location, product, offers] = await Promise.all([
    getLocationContext(country, region, city),
    getProduct(country, region, city, productSlug),
    getProductOffers(country, region, city, productSlug),
  ]);
  if (!location || !product) return { title: "Product not found", robots: { index: false, follow: false } };
  const title = `${product.displayName}${product.size ? `, ${product.size.display}` : ""} – ${location.city.name}`;
  const named = `${product.displayName}${product.size ? ` (${product.size.display})` : ""}`;
  const description =
    offers?.lowest && offers.offers.length > 0
      ? `Compare ${offers.offers.length} verified price${offers.offers.length === 1 ? "" : "s"} for ${named} in ${location.city.name}, from ${formatMoney(offers.lowest.comparablePriceMinor, offers.currencyCode)}${offers.comparedPer === "kg" ? "/kg" : ""}.`
      : (product.description ?? `${named}: product details on DealsHub ${location.city.name}.`);
  return {
    title,
    description,
    alternates: { canonical: product.path },
    openGraph: {
      title,
      description,
      url: product.path,
      ...(product.image ? { images: [{ url: new URL(product.image.url, siteUrl).toString(), width: product.image.width, height: product.image.height }] } : {}),
    },
  };
}

export default function ProductPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductSkeleton />}>
      <ProductDetails params={params} />
    </Suspense>
  );
}

async function ProductDetails({ params }: { params: Props["params"] }) {
  const { country, region, city, productSlug } = await params;
  const [location, product, offers, history] = await Promise.all([
    getLocationContext(country, region, city),
    getProduct(country, region, city, productSlug),
    getProductOffers(country, region, city, productSlug),
    getPriceHistory(country, region, city, productSlug),
  ]);
  if (!location || !product) notFound();
  // A merged duplicate resolves to the product kept; the proxy normally redirects before rendering.
  if (product.slug !== productSlug) permanentRedirect(product.path);

  const cityPath = buildCityPath({ country, region, city });
  const trail = [
    { name: location.city.name, path: cityPath },
    { name: product.category.name, path: product.category.path },
    ...(product.subcategory ? [{ name: product.subcategory.name, path: product.subcategory.path }] : []),
    { name: product.displayName, path: product.path },
  ];

  const hasOffers = !!offers && (offers.offers.length > 0 || offers.memberOffers.length > 0);
  const structured =
    offers?.lowest && offers.highest && offers.comparedPer === "item"
      ? productWithOffers(
          {
            name: product.displayName,
            brand: product.brand,
            description: product.description,
            path: product.path,
            imageUrl: product.image?.url ?? null,
            gtin: product.barcodes[0]?.code ?? null,
          },
          {
            lowPriceMinor: offers.lowest.comparablePriceMinor,
            highPriceMinor: offers.highest.comparablePriceMinor,
            offerCount: offers.offers.length,
            currencyCode: offers.currencyCode,
          },
          siteUrl,
        )
      : null;

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbList(trail, siteUrl)) }} />
      {structured ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(structured) }} /> : null}
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        {trail.slice(0, -1).map((item) => (
          <span key={item.path}>
            <Link href={item.path} className="underline-offset-4 hover:underline">
              {item.name}
            </Link>{" "}
            /{" "}
          </span>
        ))}
        <span aria-current="page">{product.name}</span>
      </nav>

      <div className="mt-6 grid gap-8 md:grid-cols-[minmax(0,20rem)_1fr]">
        <ProductImage
          image={product.image}
          alt={product.displayName}
          fallbackIcon={(product.subcategory ?? product.category).icon}
          size="full"
          className="border"
        />
        <div className="grid content-start gap-4">
          <div>
            {product.brand ? <p className="text-sm font-medium tracking-wide text-muted-foreground uppercase">{product.brand}</p> : null}
            <h1 className="text-3xl font-bold tracking-tight">{product.name}</h1>
            <p className="mt-1 text-lg text-muted-foreground">{sizeLine(product)}</p>
          </div>
          {product.description ? <p className="max-w-2xl whitespace-pre-line">{product.description}</p> : null}
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-muted-foreground">Category</dt>
            <dd>
              <Link href={product.category.path} className="text-primary underline-offset-4 hover:underline">
                {product.category.name}
              </Link>
              {product.subcategory ? (
                <>
                  {" › "}
                  <Link href={product.subcategory.path} className="text-primary underline-offset-4 hover:underline">
                    {product.subcategory.name}
                  </Link>
                </>
              ) : null}
            </dd>
            {product.barcodes.length > 0 ? (
              <>
                <dt className="text-muted-foreground">Barcode{product.barcodes.length === 1 ? "" : "s"}</dt>
                <dd className="font-mono">{product.barcodes.map((barcode) => barcode.code).join(", ")}</dd>
              </>
            ) : null}
            {product.attributes.map((attribute) => (
              <div key={attribute.key} className="contents">
                <dt className="text-muted-foreground">{attribute.label}</dt>
                <dd>{attribute.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div className="mt-10 grid gap-6">
        <Suspense fallback={<Skeleton className="h-40 w-full" />}>
          <ProductShopperPanel
            product={{ id: product.id, slug: product.slug, displayName: product.displayName, soldBy: product.soldBy }}
            location={{ country, region, city }}
            currencyCode={location.country.currencyCode}
            path={`${buildCityPath({ country, region, city })}/products/${product.slug}`}
          />
        </Suspense>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TagsIcon className="size-5 text-muted-foreground" aria-hidden /> Prices in {location.city.name}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {hasOffers ? (
              <OffersTable offers={offers} productName={product.displayName} cityName={location.city.name} />
            ) : (
              <EmptyState
                title="No verified prices right now"
                description={
                  <>
                    We only show prices we can verify from an authorised source, and we never estimate them. Store offers for
                    this product will appear here, cheapest first, once they are verified.
                  </>
                }
                action={
                  <Button asChild variant="outline">
                    <Link href={`${cityPath}/stores`}>
                      <StoreIcon aria-hidden /> Grocery stores in {location.city.name}
                    </Link>
                  </Button>
                }
              />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HistoryIcon className="size-5 text-muted-foreground" aria-hidden /> Price history
            </CardTitle>
          </CardHeader>
          <CardContent>
            {history ? (
              <PriceHistoryChart history={history} timeZone={location.city.timezone} locale={location.country.defaultLocale} />
            ) : (
              <p className="text-sm text-muted-foreground">
                No price history yet. A chart appears once enough verified prices have been recorded; gaps in coverage are
                always shown, never filled in.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ProductSkeleton() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-4 w-56" />
      <div className="mt-6 grid gap-8 md:grid-cols-[20rem_1fr]">
        <Skeleton className="aspect-square w-full" />
        <div className="space-y-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-full max-w-md" />
          <Skeleton className="h-6 w-40" />
        </div>
      </div>
    </div>
  );
}
