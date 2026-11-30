import { ClockIcon, MapPinIcon, PhoneIcon } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Store } from "@/types/store";

/** A store in a list: name, address, phone and whether its hours are verified. */
export function StoreCard({ store }: { store: Store }) {
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base">
          <Link href={store.path} className="underline-offset-4 hover:underline">
            {store.name}
          </Link>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2 text-sm text-muted-foreground">
        <p className="flex items-start gap-2">
          <MapPinIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{store.address.formatted}</span>
        </p>
        {store.phone ? (
          <p className="flex items-center gap-2">
            <PhoneIcon className="size-4 shrink-0" aria-hidden />
            <a href={`tel:${store.phone.e164}`} className="underline-offset-4 hover:underline">
              {store.phone.display}
            </a>
          </p>
        ) : null}
        <p className="flex items-center gap-2">
          <ClockIcon className="size-4 shrink-0" aria-hidden />
          {store.hours ? <Badge variant="secondary">Hours verified</Badge> : <span>Hours not verified yet</span>}
        </p>
      </CardContent>
    </Card>
  );
}
