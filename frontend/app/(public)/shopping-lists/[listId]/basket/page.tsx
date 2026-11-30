import { CalculatorIcon, CircleCheckIcon, TriangleAlertIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ShopperPage } from "@/components/account/shopper-page";
import { EmptyState } from "@/components/common/empty-state";
import { RetailerMark } from "@/components/stores/retailer-mark";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requireUser } from "@/features/shopper/require-user";
import { formatCalendarDate, formatMoney } from "@/lib/format";
import { getBasket } from "@/services/server/shopper-service";
import type { Basket } from "@/types/shopper";

export const metadata: Metadata = { title: "Cheapest basket", robots: { index: false, follow: false } };

type Props = PageProps<"/shopping-lists/[listId]/basket">;

const OBJECT_ID = /^[a-f\d]{24}$/i;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function BasketPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-10 h-96 w-full max-w-5xl" />}>
      <BasketDetails params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function storeNames(entry: Basket["storeBaskets"][number]): string {
  if (entry.stores.length === 1) return entry.stores[0]!.name;
  return `${entry.stores.length} stores (same prices)`;
}

async function BasketDetails({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const [{ listId }, query] = await Promise.all([params, searchParams]);
  if (!OBJECT_ID.test(listId)) notFound();
  await requireUser(`/shopping-lists/${listId}/basket`);
  const maxStores = Math.min(4, Math.max(1, Number.parseInt(one(query.maxStores) ?? "2", 10) || 2));
  const minCoverage = [0, 50, 75, 100].includes(Number(one(query.minCoverage))) ? Number(one(query.minCoverage)) : 0;
  const preferredRaw = query.preferred;
  const preferred = (Array.isArray(preferredRaw) ? preferredRaw : preferredRaw ? [preferredRaw] : []).filter((id) => OBJECT_ID.test(id)).slice(0, 20);
  const basket = await getBasket(listId, { maxStores, minCoverage, preferredStores: preferred });
  if (!basket) notFound();

  const currency = basket.currencyCode;
  const itemsById = new Map(basket.items.map((item) => [item.id, item]));
  const quantity = (itemId: string) => {
    const item = itemsById.get(itemId);
    if (!item) return "";
    return item.unit === "kg" || item.unit === "lb" ? `${item.quantity} ${item.unit}` : `× ${item.quantity}`;
  };
  const plan = basket.plan;
  const oneStore = basket.tradeOffs[0];
  const best = basket.tradeOffs.at(-1);

  return (
    <ShopperPage
      title="Cheapest basket"
      current="/shopping-lists"
      description={
        <>
          For the items still to buy on your list, with the current verified offers in {basket.city.name}. Prices before tax.{" "}
          <Link href={`/shopping-lists/${basket.listId}`} className="font-medium text-primary underline-offset-4 hover:underline">
            Back to the list
          </Link>
        </>
      }
    >
      <form method="get" className="grid gap-4 rounded-xl border p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="grid gap-1.5 text-sm font-medium">
          Stores you&apos;re willing to visit
          <NativeSelect name="maxStores" defaultValue={String(maxStores)} className="w-full">
            <NativeSelectOption value="1">One store only</NativeSelectOption>
            <NativeSelectOption value="2">Up to 2 stores</NativeSelectOption>
            <NativeSelectOption value="3">Up to 3 stores</NativeSelectOption>
            <NativeSelectOption value="4">Up to 4 stores</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Items that must have a price
          <NativeSelect name="minCoverage" defaultValue={String(minCoverage)} className="w-full">
            <NativeSelectOption value="0">Any share</NativeSelectOption>
            <NativeSelectOption value="50">At least half</NativeSelectOption>
            <NativeSelectOption value="75">At least three quarters</NativeSelectOption>
            <NativeSelectOption value="100">All of them</NativeSelectOption>
          </NativeSelect>
        </label>
        <Button type="submit" variant="outline">
          Recalculate
        </Button>
        {basket.storeChoices.length > 0 ? (
          <fieldset className="grid gap-2 sm:col-span-3">
            <legend className="text-sm font-medium">Preferred stores (optional: only these are used)</legend>
            <div className="grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
              {basket.storeChoices.map((store) => (
                <label key={store.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="preferred" value={store.id} defaultChecked={preferred.includes(store.id)} className="size-4 accent-primary" />
                  {store.retailerName}, {store.name}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        <p className="text-xs text-muted-foreground sm:col-span-3">
          Travel distance isn&apos;t used: DealsHub doesn&apos;t know where you are, only your city.
        </p>
      </form>

      {basket.items.length === 0 ? (
        <EmptyState icon={CalculatorIcon} title="Nothing left to buy" description="Every item on the list is marked as bought." />
      ) : basket.storeBaskets.length === 0 ? (
        <EmptyState
          icon={CalculatorIcon}
          title="No verified prices for this list right now"
          description="None of the products still to buy has a current verified offer in this city. We never guess prices."
        />
      ) : (
        <>
          {basket.belowMinimumCoverage ? (
            <Alert>
              <TriangleAlertIcon aria-hidden />
              <AlertDescription>No combination of stores has a price for that many items. Lower the requirement or allow more stores.</AlertDescription>
            </Alert>
          ) : null}
          {plan ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex flex-wrap items-center gap-2">
                  {formatMoney(plan.totalMinor, currency)}
                  {plan.complete ? (
                    <Badge>
                      <CircleCheckIcon aria-hidden /> Complete
                    </Badge>
                  ) : (
                    <Badge variant="outline">Incomplete</Badge>
                  )}
                </CardTitle>
                <CardDescription>
                  Recommended: {plan.storeBasketIndices.length} store{plan.storeBasketIndices.length === 1 ? "" : "s"}, {plan.lines.length} of {basket.items.length}{" "}
                  items priced ({plan.coveragePercent}%).
                  {plan.savingsMinor > 0 ? ` You save ${formatMoney(plan.savingsMinor, currency)} on the regular prices shown.` : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4">
                <div className="overflow-x-auto rounded-xl border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item</TableHead>
                        <TableHead>Store</TableHead>
                        <TableHead className="text-right">Price</TableHead>
                        <TableHead className="text-right">Subtotal</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {plan.lines.map((line) => {
                        const group = basket.storeBaskets[line.storeBasketIndex]!;
                        return (
                          <TableRow key={line.itemId}>
                            <TableCell className="min-w-40 whitespace-normal">
                              <span className="font-medium">{itemsById.get(line.itemId)?.name}</span>{" "}
                              <span className="text-muted-foreground">{quantity(line.itemId)}</span>
                            </TableCell>
                            <TableCell className="min-w-40 whitespace-normal">
                              {group.retailer.name}, {line.offer.store?.name ?? storeNames(group)}
                              <span className="block text-xs text-muted-foreground">
                                {line.offer.expiryDate ? `Until ${formatCalendarDate(line.offer.expiryDate)}` : "End date not stated"}
                              </span>
                            </TableCell>
                            <TableCell className="text-right tabular-nums">
                              {line.offer.promotionType === "multi_buy" && line.offer.multiBuyQuantity ? `${line.offer.multiBuyQuantity} for ` : ""}
                              {formatMoney(line.offer.salePriceMinor, currency)}
                              {line.offer.priceUnit === "item" ? "" : `/${line.offer.priceUnit}`}
                            </TableCell>
                            <TableCell className="text-right font-medium tabular-nums">{formatMoney(line.costMinor, currency)}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
                {plan.missingItemIds.length > 0 ? (
                  <div className="text-sm">
                    <p className="font-medium">Not included ({plan.missingItemIds.length}): no verified price at these stores</p>
                    <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                      {plan.missingItemIds.map((id) => (
                        <li key={id}>
                          {itemsById.get(id)?.name}
                          {itemsById.get(id)?.kind === "custom" ? " (your own item, never priced)" : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {basket.tradeOffs.length > 1 && oneStore && best ? (
            <section aria-labelledby="trade-off" className="grid gap-3">
              <h2 id="trade-off" className="text-xl font-semibold">
                Saving money vs. visiting more stores
              </h2>
              <div className="overflow-x-auto rounded-xl border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Stores</TableHead>
                      <TableHead className="text-right">Items priced</TableHead>
                      <TableHead className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {basket.tradeOffs.map((entry) => (
                      <TableRow key={entry.stores}>
                        <TableCell>{entry.stores}</TableCell>
                        <TableCell className="text-right tabular-nums">{entry.coveragePercent}%</TableCell>
                        <TableCell className="text-right tabular-nums">{formatMoney(entry.totalMinor, currency)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {best.coveragePercent === oneStore.coveragePercent && best.totalMinor < oneStore.totalMinor ? (
                <p className="text-sm text-muted-foreground">
                  Visiting {best.stores} stores saves {formatMoney(oneStore.totalMinor - best.totalMinor, currency)} compared with the best single store.
                </p>
              ) : null}
            </section>
          ) : null}

          <section aria-labelledby="by-store" className="grid gap-3">
            <h2 id="by-store" className="text-xl font-semibold">
              The whole list at one store
            </h2>
            <ul className="grid gap-3">
              {basket.storeBaskets.slice(0, 8).map((entry, index) => (
                <li key={index} className="grid gap-2 rounded-xl border p-4 sm:grid-cols-[auto_1fr_auto] sm:items-center">
                  <RetailerMark name={entry.retailer.name} logoUrl={entry.retailer.logoUrl} />
                  <div className="min-w-0">
                    <p className="font-medium">
                      {entry.retailer.name}, {storeNames(entry)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {entry.lines.length} of {basket.items.length} items priced
                      {entry.missingItemIds.length > 0 ? ` · missing: ${entry.missingItemIds.map((id) => itemsById.get(id)?.name).join(", ")}` : ""}
                    </p>
                    {entry.stores.length > 1 ? (
                      <p className="text-xs text-muted-foreground">{entry.stores.map((store) => store.name).join(", ")}</p>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-semibold tabular-nums">{formatMoney(entry.totalMinor, currency)}</p>
                    {entry.complete ? <Badge>Complete</Badge> : <Badge variant="outline">Incomplete</Badge>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </ShopperPage>
  );
}
