import { HeartIcon, StoreIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ShopperPage } from "@/components/account/shopper-page";
import { ProductImage } from "@/components/catalogue/product-image";
import { EmptyState } from "@/components/common/empty-state";
import { PriceTag } from "@/components/deals/price-tag";
import { ActionButton } from "@/components/shopper/shopper-controls";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser, shopperCity } from "@/features/shopper/require-user";
import { toggleFavoriteAction } from "@/features/shopper/actions";
import { getFavorites } from "@/services/server/shopper-service";

export const metadata: Metadata = { title: "Favourites", robots: { index: false, follow: false } };

export default function FavoritesPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-10 h-96 w-full max-w-5xl" />}>
      <Favorites />
    </Suspense>
  );
}

async function Favorites() {
  const user = await requireUser("/favorites");
  const city = await shopperCity(user);
  if (!city) {
    return (
      <ShopperPage title="Favourites" current="/favorites">
        <EmptyState
          icon={HeartIcon}
          title="Choose your city first"
          description="Favourites show the current prices in your city."
          action={
            <Button asChild>
              <Link href="/account">Choose your city</Link>
            </Button>
          }
        />
      </ShopperPage>
    );
  }
  const favorites = await getFavorites(city);
  const cityPath = `/${city.country}/${city.region}/${city.city}`;

  return (
    <ShopperPage
      title="Favourites"
      current="/favorites"
      description={`Your saved products and stores, with the current verified prices${city.name ? ` in ${city.name}` : ""}.`}
    >
      <section aria-labelledby="favorite-products" className="grid gap-4">
        <h2 id="favorite-products" className="text-xl font-semibold">
          Products
        </h2>
        {favorites.products.length === 0 ? (
          <EmptyState
            icon={HeartIcon}
            title="No saved products yet"
            description="Use “Save product” on a product page to keep it here with its best current price."
            action={
              <Button asChild variant="outline">
                <Link href={`${cityPath}/deals`}>Browse deals</Link>
              </Button>
            }
          />
        ) : (
          <ul className="grid gap-3">
            {favorites.products.map((favorite) => (
              <li key={favorite.productId} className="grid gap-4 rounded-xl border p-4 sm:grid-cols-[4rem_1fr_auto] sm:items-center">
                {favorite.product ? (
                  <ProductImage image={favorite.product.image} alt="" fallbackIcon={(favorite.product.subcategory ?? favorite.product.category).icon} className="size-16" />
                ) : (
                  <span className="hidden sm:block" />
                )}
                <div className="min-w-0">
                  {favorite.product ? (
                    <Link href={favorite.product.path} className="font-medium underline-offset-4 hover:underline">
                      {favorite.displayName}
                    </Link>
                  ) : (
                    <span className="font-medium">{favorite.displayName}</span>
                  )}
                  {favorite.product?.size ? <p className="text-sm text-muted-foreground">{favorite.product.size.display}</p> : null}
                  {favorite.bestOffer ? (
                    <div className="mt-2 grid gap-1">
                      <PriceTag deal={favorite.bestOffer} />
                      <p className="text-sm text-muted-foreground">
                        Best price at {favorite.bestOffer.retailer.name}, {favorite.bestOffer.placeLabel}
                        {favorite.offerCount > 1 ? ` · ${favorite.offerCount} offers` : ""}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">
                      {favorite.product ? "No verified offer right now." : "Not sold in this city on DealsHub any more."}
                    </p>
                  )}
                </div>
                <ActionButton
                  action={toggleFavoriteAction}
                  fields={{ type: "product", id: favorite.productId, saved: "1" }}
                  label="Remove"
                  accessibleLabel={`Remove ${favorite.displayName} from favourites`}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="favorite-stores" className="grid gap-4">
        <h2 id="favorite-stores" className="text-xl font-semibold">
          Stores
        </h2>
        {favorites.stores.length === 0 ? (
          <EmptyState icon={StoreIcon} title="No saved stores yet" description="Use “Save store” on a store page to see its deals from here." />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {favorites.stores.map((store) => (
              <li key={store.storeId} className="flex items-start gap-3 rounded-xl border p-4">
                <RetailerMark name={store.retailer.name} logoUrl={store.retailer.logoUrl} />
                <div className="min-w-0 flex-1">
                  {store.path ? (
                    <Link href={store.path} className="font-medium underline-offset-4 hover:underline">
                      {store.name}
                    </Link>
                  ) : (
                    <span className="font-medium">{store.name}</span>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {store.retailer.name}
                    {store.cityName ? ` · ${store.cityName}` : ""}
                  </p>
                  {store.path ? (
                    <Link href={`${cityPath}/deals?store=${encodeURIComponent(store.slug)}`} className="mt-1 inline-block text-sm font-medium text-primary underline-offset-4 hover:underline">
                      Deals at this store
                    </Link>
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground">{store.available ? "In another city." : "No longer listed on DealsHub."}</p>
                  )}
                </div>
                <ActionButton
                  action={toggleFavoriteAction}
                  fields={{ type: "store", id: store.storeId, saved: "1" }}
                  label="Remove"
                  accessibleLabel={`Remove ${store.name} from favourites`}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </ShopperPage>
  );
}
