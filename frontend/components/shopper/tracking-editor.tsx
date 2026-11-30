"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IDLE_FORM_STATE } from "@/features/admin/form-state";
import { deleteTrackingAction, updateTrackingAction } from "@/features/shopper/actions";

/** Change a tracking's target, pause or resume it, or stop it. */
export function TrackingEditor({
  trackingId,
  productName,
  targetPriceMinor,
  enabled,
  currencyCode,
  per,
}: {
  trackingId: string;
  productName: string;
  targetPriceMinor: number | null;
  enabled: boolean;
  currencyCode: string;
  per: "item" | "kg";
}) {
  const fid = useFieldIds("tracking");
  const [state, save, saving] = useActionState(updateTrackingAction, IDLE_FORM_STATE);
  const [toggleState, toggle, toggling] = useActionState(updateTrackingAction, IDLE_FORM_STATE);
  const [removeState, remove, removing] = useActionState(deleteTrackingAction, IDLE_FORM_STATE);
  return (
    <div className="grid gap-2">
      <form action={save} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="trackingId" value={trackingId} />
        <div className="grid gap-1">
          <Label htmlFor={fid("target")} className="text-xs">
            Target ({currencyCode}
            {per === "kg" ? "/kg" : ""})
          </Label>
          <Input
            id={fid("target")}
            name="targetPrice"
            inputMode="decimal"
            placeholder="any drop"
            defaultValue={targetPriceMinor !== null ? (targetPriceMinor / 100).toFixed(2) : ""}
            className="h-8 w-28"
            aria-label={`Target price for ${productName}`}
          />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={saving}>
          Save
        </Button>
      </form>
      <div className="flex flex-wrap gap-2">
        <form action={toggle}>
          <input type="hidden" name="trackingId" value={trackingId} />
          <input type="hidden" name="enabled" value={enabled ? "0" : "1"} />
          <Button type="submit" size="sm" variant="ghost" disabled={toggling}>
            {enabled ? "Pause" : "Resume"}
          </Button>
        </form>
        <form action={remove}>
          <input type="hidden" name="trackingId" value={trackingId} />
          <Button type="submit" size="sm" variant="ghost" disabled={removing} aria-label={`Stop tracking ${productName}`}>
            Stop tracking
          </Button>
        </form>
      </div>
      {[state, toggleState, removeState].map((entry, index) => (entry.status === "error" ? <FormMessage key={index} state={entry} /> : null))}
    </div>
  );
}
