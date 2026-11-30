import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getFavoriteIds, getShoppingLists, getTrackingFor } from "@/services/server/shopper-service";
import { getCurrentUser } from "@/services/server/session";
import { AddToListForm, type CitySlugs, CompareButton, FavoriteButton, TrackPriceForm } from "./shopper-controls";

/**
 * The product page's personal tools: save, track the price, add to a list (signed in), and
 * compare (anyone). Streams in separately, so the cached product page stays fast.
 */
export async function ProductShopperPanel({
  product,
  location,
  currencyCode,
  path,
}: {
  product: { id: string; slug: string; displayName: string; soldBy: string };
  location: CitySlugs;
  currencyCode: string;
  path: string;
}) {
  const comparePath = `/${location.country}/${location.region}/${location.city}/compare`;
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Card>
        <CardContent className="grid gap-4 pt-6">
          <p className="text-sm text-muted-foreground">
            <Link href={`/login?next=${encodeURIComponent(path)}`} className="font-medium text-primary underline-offset-4 hover:underline">
              Sign in
            </Link>{" "}
            or{" "}
            <Link href={`/register?next=${encodeURIComponent(path)}`} className="font-medium text-primary underline-offset-4 hover:underline">
              create a free account
            </Link>{" "}
            to save this product, track its price and add it to a shopping list.
          </p>
          <CompareButton slug={product.slug} comparePath={comparePath} />
        </CardContent>
      </Card>
    );
  }
  const [ids, tracking, lists] = await Promise.all([getFavoriteIds(), getTrackingFor(product.id, location), getShoppingLists()]);
  const byWeight = product.soldBy === "weight";
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your tools</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-2">
        <div className="grid content-start gap-4">
          <div className="flex flex-wrap gap-3">
            <FavoriteButton type="product" id={product.id} saved={ids.productIds.includes(product.id)} label="product" />
            <CompareButton slug={product.slug} comparePath={comparePath} />
          </div>
          <section aria-label="Price alert" className="grid gap-2">
            <h3 className="font-medium">Price alert</h3>
            <TrackPriceForm
              productId={product.id}
              location={location}
              currencyCode={currencyCode}
              per={byWeight ? "kg" : "item"}
              tracking={tracking ? { id: tracking.id, targetPriceMinor: tracking.targetPriceMinor, bestPriceMinor: tracking.bestPriceMinor } : null}
            />
          </section>
        </div>
        <section aria-label="Shopping list" className="grid content-start gap-2">
          <h3 className="font-medium">Shopping list</h3>
          <AddToListForm productId={product.id} location={location} soldByWeight={byWeight} lists={lists.filter((list) => list.city?.id).map((list) => ({ id: list.id, name: list.name }))} />
        </section>
      </CardContent>
    </Card>
  );
}

/** "Save store" on a store page (signed-in shoppers). */
export async function StoreFavoritePanel({ storeId, path }: { storeId: string; path: string }) {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Link href={`/login?next=${encodeURIComponent(path)}`} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
        Sign in to save this store
      </Link>
    );
  }
  const ids = await getFavoriteIds();
  return <FavoriteButton type="store" id={storeId} saved={ids.storeIds.includes(storeId)} label="store" />;
}
