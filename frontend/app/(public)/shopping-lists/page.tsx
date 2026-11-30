import { ListChecksIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { cityChoiceValue } from "@/components/account/city-choice";
import { ShopperPage } from "@/components/account/shopper-page";
import { EmptyState } from "@/components/common/empty-state";
import { CreateListForm } from "@/components/shopper/list-forms";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser, shopperCity } from "@/features/shopper/require-user";
import { formatDateTime } from "@/lib/format";
import { getLocationTree } from "@/services/server/location-service";
import { getShoppingLists } from "@/services/server/shopper-service";

export const metadata: Metadata = { title: "Shopping lists", robots: { index: false, follow: false } };

export default function ShoppingListsPage({ searchParams }: PageProps<"/shopping-lists">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-10 h-96 w-full max-w-5xl" />}>
      <Lists searchParams={searchParams} />
    </Suspense>
  );
}

async function Lists({ searchParams }: { searchParams: PageProps<"/shopping-lists">["searchParams"] }) {
  const user = await requireUser("/shopping-lists");
  const [lists, tree, city, params] = await Promise.all([getShoppingLists(), getLocationTree(), shopperCity(user), searchParams]);

  return (
    <ShopperPage
      title="Shopping lists"
      current="/shopping-lists"
      description="Lists are priced with the current verified offers in their city. Open a list to see its cheapest basket."
    >
      {params.deleted ? (
        <Alert>
          <AlertDescription>The list was deleted.</AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>New list</CardTitle>
        </CardHeader>
        <CardContent>
          <CreateListForm tree={tree} defaultCity={city ? cityChoiceValue(city.country, city.region, city.city) : undefined} />
        </CardContent>
      </Card>
      {lists.length === 0 ? (
        <EmptyState icon={ListChecksIcon} title="No lists yet" description="Create a list, then add products from the catalogue or your own items." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {lists.map((list) => (
            <li key={list.id} className="rounded-xl border p-4">
              <Link href={`/shopping-lists/${list.id}`} className="text-lg font-semibold underline-offset-4 hover:underline">
                {list.name}
              </Link>
              <p className="text-sm text-muted-foreground">
                {list.itemCount} item{list.itemCount === 1 ? "" : "s"}
                {list.purchasedCount > 0 ? ` · ${list.purchasedCount} bought` : ""} · {list.city?.name ?? "City no longer available"}
              </p>
              <p className="text-xs text-muted-foreground">Updated {formatDateTime(list.updatedAt)}</p>
            </li>
          ))}
        </ul>
      )}
    </ShopperPage>
  );
}
