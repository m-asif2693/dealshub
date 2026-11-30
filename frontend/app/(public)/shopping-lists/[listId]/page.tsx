import { CalculatorIcon, SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { cityChoiceValue } from "@/components/account/city-choice";
import { ShopperPage } from "@/components/account/shopper-page";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { EmptyState } from "@/components/common/empty-state";
import { AddProductButton, CustomItemForm, ListItemRow, ListSettingsForm } from "@/components/shopper/list-forms";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { deleteListAction } from "@/features/shopper/actions";
import { requireUser } from "@/features/shopper/require-user";
import { formatMoney } from "@/lib/format";
import { searchCatalogue } from "@/services/server/deal-service";
import { getLocationTree } from "@/services/server/location-service";
import { getShoppingList } from "@/services/server/shopper-service";

export const metadata: Metadata = { title: "Shopping list", robots: { index: false, follow: false } };

type Props = PageProps<"/shopping-lists/[listId]">;

export default function ShoppingListPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-10 h-96 w-full max-w-5xl" />}>
      <ListDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ListDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ listId }, query] = await Promise.all([params, searchParams]);
  if (!/^[a-f\d]{24}$/i.test(listId)) notFound();
  await requireUser(`/shopping-lists/${listId}`);
  const [list, tree] = await Promise.all([getShoppingList(listId), getLocationTree()]);
  if (!list) notFound();
  const q = (Array.isArray(query.q) ? query.q[0] : query.q)?.trim().slice(0, 100) ?? "";
  const citySlugs = list.city ? list.city.path.split("/").filter(Boolean) : [];
  const [country = "", region = "", city = ""] = citySlugs;
  const results = q && list.city ? await searchCatalogue(country, region, city, q) : null;
  const currency = list.currencyCode;
  const remainingItems = list.items.filter((item) => !item.purchased);
  const boughtItems = list.items.filter((item) => item.purchased);
  const { summary } = list;

  return (
    <ShopperPage
      title={list.name}
      current="/shopping-lists"
      description={list.city ? `Priced in ${list.city.name}, before tax.` : "This list's city is not available any more: choose another one below."}
      actions={
        remainingItems.length > 0 && list.city ? (
          <Button asChild>
            <Link href={`/shopping-lists/${list.id}/basket`}>
              <CalculatorIcon aria-hidden /> Cheapest basket
            </Link>
          </Button>
        ) : null
      }
    >
      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
          <CardDescription>
            {summary.totalItems} item{summary.totalItems === 1 ? "" : "s"}: {summary.purchased} bought, {summary.remaining} to buy.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          {summary.remaining === 0 ? (
            <p>Nothing left to buy.</p>
          ) : summary.pricedRemaining === 0 || !currency ? (
            <p>No item still to buy has a verified price right now, so there is no estimate.</p>
          ) : (
            <>
              <p>
                <span className="text-2xl font-bold">{formatMoney(summary.estimatedTotalMinor, currency)}</span> estimated
                {summary.complete ? " for everything still to buy" : ` for ${summary.pricedRemaining} of the ${summary.remaining} items still to buy`}, at each
                item&apos;s cheapest current price.
              </p>
              {!summary.complete ? (
                <p className="font-medium text-amber-700 dark:text-amber-400">
                  Incomplete estimate: {summary.unpricedItemIds.length} item{summary.unpricedItemIds.length === 1 ? " has" : "s have"} no verified price and{" "}
                  {summary.unpricedItemIds.length === 1 ? "is" : "are"} not counted.
                </p>
              ) : null}
              {summary.savingsMinor > 0 ? <p>You save {formatMoney(summary.savingsMinor, currency)} compared with the regular prices shown by the stores.</p> : null}
            </>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="list-items" className="grid gap-3">
        <h2 id="list-items" className="text-xl font-semibold">
          To buy
        </h2>
        {remainingItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add products from the catalogue or your own items below.</p>
        ) : (
          <ul className="grid gap-3">
            {remainingItems.map((item) => (
              <ListItemRow key={item.id} listId={list.id} item={item} currencyCode={currency} />
            ))}
          </ul>
        )}
        {boughtItems.length > 0 ? (
          <details className="rounded-xl border p-4">
            <summary className="cursor-pointer font-medium">Bought ({boughtItems.length})</summary>
            <ul className="mt-3 grid gap-3">
              {boughtItems.map((item) => (
                <ListItemRow key={item.id} listId={list.id} item={item} currencyCode={currency} />
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {list.city ? (
        <Card>
          <CardHeader>
            <CardTitle>Add a product</CardTitle>
            <CardDescription>Catalogue products are priced with the verified offers in {list.city.name}.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <form method="get" role="search" className="flex gap-2">
              <label htmlFor="product-search" className="sr-only">
                Search the catalogue
              </label>
              <Input id="product-search" name="q" defaultValue={q} maxLength={100} placeholder="Milk, eggs, a brand…" />
              <Button type="submit" variant="outline">
                <SearchIcon aria-hidden /> Search
              </Button>
            </form>
            {results === null ? null : results.result.products.length === 0 ? (
              <EmptyState
                icon={SearchIcon}
                title={`No product matches “${q}”`}
                description="Try another word, or add it as your own item below."
              />
            ) : (
              <ul className="grid gap-2">
                {results.result.products.slice(0, 10).map(({ product, bestOffer }) => (
                  <li key={product.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                    <div className="min-w-0">
                      <p className="font-medium">{product.displayName}</p>
                      <p className="text-sm text-muted-foreground">
                        {[product.size?.display, bestOffer ? `from ${formatMoney(bestOffer.effectivePriceMinor, bestOffer.currencyCode)} at ${bestOffer.retailer.name}` : "no verified offer now"]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <AddProductButton listId={list.id} productId={product.id} productName={product.displayName} soldByWeight={product.soldBy === "weight"} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Add your own item</CardTitle>
          <CardDescription>For things that aren&apos;t in the catalogue. They are listed but never priced.</CardDescription>
        </CardHeader>
        <CardContent>
          <CustomItemForm listId={list.id} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>List settings</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6">
          <ListSettingsForm
            listId={list.id}
            name={list.name}
            tree={tree}
            city={list.city && country ? cityChoiceValue(country, region, city) : undefined}
          />
          <div className="border-t pt-4">
            <ConfirmAction
              action={deleteListAction}
              fields={{ listId: list.id }}
              triggerLabel="Delete list"
              title={`Delete “${list.name}”?`}
              description="The list and its items are deleted for good."
              confirmLabel="Delete list"
              destructive
            />
          </div>
        </CardContent>
      </Card>
    </ShopperPage>
  );
}
