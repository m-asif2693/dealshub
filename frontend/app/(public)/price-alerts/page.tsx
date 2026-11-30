import { BellRingIcon, ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ShopperPage } from "@/components/account/shopper-page";
import { EmptyState } from "@/components/common/empty-state";
import { ActionButton } from "@/components/shopper/shopper-controls";
import { TrackingEditor } from "@/components/shopper/tracking-editor";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { markAlertsReadAction } from "@/features/shopper/actions";
import { requireUser } from "@/features/shopper/require-user";
import { formatDateTime, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getPriceAlerts, getPriceTrackings } from "@/services/server/shopper-service";

export const metadata: Metadata = { title: "Price alerts", robots: { index: false, follow: false } };

export default function PriceAlertsPage() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-10 h-96 w-full max-w-5xl" />}>
      <PriceAlerts />
    </Suspense>
  );
}

function per(comparedPer: "item" | "kg"): string {
  return comparedPer === "kg" ? "/kg" : "";
}

async function PriceAlerts() {
  await requireUser("/price-alerts");
  const [trackings, alerts] = await Promise.all([getPriceTrackings(), getPriceAlerts()]);

  return (
    <ShopperPage
      title="Price alerts"
      current="/price-alerts"
      description="Products you track and the verified prices that met them. Alerts come only from offers DealsHub has verified, never from unchecked changes."
    >
      <section aria-labelledby="alerts" className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="alerts" className="text-xl font-semibold">
            Alerts {alerts.unread > 0 ? <Badge className="ml-1 align-middle">{alerts.unread} new</Badge> : null}
          </h2>
          {alerts.unread > 0 ? <ActionButton action={markAlertsReadAction} fields={{}} label="Mark all as read" /> : null}
        </div>
        {alerts.items.length === 0 ? (
          <EmptyState
            icon={BellRingIcon}
            title="No alerts yet"
            description="When a verified offer reaches your target, or a verified price drops, it appears here with the previous price and the source."
          />
        ) : (
          <ul className="grid gap-3">
            {alerts.items.map((alert) => (
              <li key={alert.id} className={cn("grid gap-1 rounded-xl border p-4", !alert.read && "border-primary/40 bg-primary/5")}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={alert.productPath} className="font-medium underline-offset-4 hover:underline">
                    {alert.productName}
                  </Link>
                  <span className="text-xs text-muted-foreground">{formatDateTime(alert.createdAt)}</span>
                </div>
                <p className="text-sm">
                  <span className="font-semibold">
                    {formatMoney(alert.priceMinor, alert.currencyCode)}
                    {per(alert.comparedPer)}
                  </span>{" "}
                  at {alert.retailerName}, {alert.placeLabel}.{" "}
                  {alert.previousPriceMinor !== null ? (
                    <>
                      Previous verified price {formatMoney(alert.previousPriceMinor, alert.currencyCode)}
                      {per(alert.comparedPer)}
                      {alert.differenceMinor !== null && alert.differenceMinor > 0 ? ` (${formatMoney(alert.differenceMinor, alert.currencyCode)} less)` : ""}.
                    </>
                  ) : null}
                </p>
                <p className="text-xs text-muted-foreground">
                  {alert.reason === "target_reached" && alert.targetPriceMinor !== null
                    ? `Your target: ${formatMoney(alert.targetPriceMinor, alert.currencyCode)}${per(alert.comparedPer)}.`
                    : "The verified price dropped."}{" "}
                  {alert.offerEndsAt ? `Offer ends ${formatDateTime(alert.offerEndsAt)}.` : ""}
                  {alert.sourceUrl ? (
                    <>
                      {" "}
                      <a href={alert.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                        Source <ExternalLinkIcon className="size-3" aria-hidden />
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    </>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="trackings" className="grid gap-4">
        <h2 id="trackings" className="text-xl font-semibold">
          Tracked products
        </h2>
        {trackings.items.length === 0 ? (
          <EmptyState icon={BellRingIcon} title="You aren't tracking any price" description="Use “Track price” on a product page, with or without a target price." />
        ) : (
          <ul className="grid gap-3">
            {trackings.items.map((tracking) => (
              <li key={tracking.id} className="grid gap-3 rounded-xl border p-4 sm:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  {tracking.product ? (
                    <Link href={tracking.product.path} className="font-medium underline-offset-4 hover:underline">
                      {tracking.displayName}
                    </Link>
                  ) : (
                    <span className="font-medium">{tracking.displayName}</span>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {tracking.city?.name ?? "City no longer available"}
                    {tracking.enabled ? "" : " · paused"}
                  </p>
                  <p className="mt-1 text-sm">
                    {tracking.bestPriceMinor !== null && tracking.bestOffer
                      ? `Best verified price now: ${formatMoney(tracking.bestPriceMinor, tracking.currencyCode)}${per(tracking.comparedPer)} at ${tracking.bestOffer.retailer.name}.`
                      : "No verified offer right now."}
                  </p>
                </div>
                <TrackingEditor
                  trackingId={tracking.id}
                  productName={tracking.displayName}
                  targetPriceMinor={tracking.targetPriceMinor}
                  enabled={tracking.enabled}
                  currencyCode={tracking.currencyCode}
                  per={tracking.comparedPer}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </ShopperPage>
  );
}
