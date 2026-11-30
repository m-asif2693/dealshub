"use client";

import { BellRingIcon, HeartIcon, ListPlusIcon, ScaleIcon } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, useSyncExternalStore } from "react";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { type FormState, IDLE_FORM_STATE } from "@/features/admin/form-state";
import { addProductToListAction, deleteTrackingAction, toggleFavoriteAction, trackPriceAction } from "@/features/shopper/actions";
import { COMPARE_LIMIT, compareListSnapshot, parseCompareList, subscribeCompareList, writeCompareList } from "@/features/shopper/compare-list";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface CitySlugs {
  country: string;
  region: string;
  city: string;
}

/** Save or remove a product or a store. */
export function FavoriteButton({ type, id, saved, label }: { type: "product" | "store"; id: string; saved: boolean; label: string }) {
  const [state, action, pending] = useActionState(toggleFavoriteAction, IDLE_FORM_STATE);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="saved" value={saved ? "1" : "0"} />
      <Button type="submit" variant={saved ? "secondary" : "outline"} disabled={pending} aria-pressed={saved}>
        <HeartIcon className={cn(saved && "fill-current text-deal")} aria-hidden />
        {saved ? `Saved` : `Save ${label}`}
      </Button>
      {state.status === "error" ? <FormMessage state={state} /> : null}
    </form>
  );
}

/** Start tracking a product's price in this city (optionally with a target), or stop. */
export function TrackPriceForm({
  productId,
  location,
  currencyCode,
  per,
  tracking,
}: {
  productId: string;
  location: CitySlugs;
  currencyCode: string;
  per: "item" | "kg";
  tracking: { id: string; targetPriceMinor: number | null; bestPriceMinor: number | null } | null;
}) {
  const fid = useFieldIds("track");
  const [state, action, pending] = useActionState(trackPriceAction, IDLE_FORM_STATE);
  const [stopState, stop, stopping] = useActionState(deleteTrackingAction, IDLE_FORM_STATE);
  const hint = `Optional. Leave empty to be alerted whenever a verified price drops${per === "kg" ? ". Price per kg" : ""}.`;
  return (
    <div className="grid gap-3">
      {tracking ? (
        <p className="flex items-center gap-2 text-sm">
          <BellRingIcon className="size-4 text-primary" aria-hidden />
          {tracking.targetPriceMinor !== null
            ? `Tracking: alert at ${formatMoney(tracking.targetPriceMinor, currencyCode)}${per === "kg" ? "/kg" : ""} or less.`
            : "Tracking: alert when a verified price drops."}
        </p>
      ) : null}
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <input type="hidden" name="productId" value={productId} />
        <input type="hidden" name="country" value={location.country} />
        <input type="hidden" name="region" value={location.region} />
        <input type="hidden" name="city" value={location.city} />
        <Field id={fid("target")} label={`Target price (${currencyCode})`} optional hint={hint} error={state.fieldErrors?.targetPrice}>
          <Input
            id={fid("target")}
            name="targetPrice"
            inputMode="decimal"
            placeholder="3.50"
            defaultValue={tracking?.targetPriceMinor ? (tracking.targetPriceMinor / 100).toFixed(2) : ""}
            className="max-w-36"
            aria-describedby={describedBy(fid("target"), { hint, error: state.fieldErrors?.targetPrice })}
          />
        </Field>
        <Button type="submit" variant="outline" disabled={pending}>
          <BellRingIcon aria-hidden /> {tracking ? "Update tracking" : "Track price"}
        </Button>
      </form>
      <FormMessage state={state} />
      {tracking ? (
        <form action={stop}>
          <input type="hidden" name="trackingId" value={tracking.id} />
          <Button type="submit" variant="link" className="h-auto p-0" disabled={stopping}>
            Stop tracking
          </Button>
          <FormMessage state={stopState} />
        </form>
      ) : null}
    </div>
  );
}

/** Add the product to one of the shopper's lists (or a new one). */
export function AddToListForm({
  productId,
  location,
  soldByWeight,
  lists,
}: {
  productId: string;
  location: CitySlugs;
  soldByWeight: boolean;
  lists: { id: string; name: string }[];
}) {
  const fid = useFieldIds("add-to-list");
  const [state, action, pending] = useActionState(addProductToListAction, IDLE_FORM_STATE);
  const [listId, setListId] = useState(lists[0]?.id ?? "new");
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="country" value={location.country} />
      <input type="hidden" name="region" value={location.region} />
      <input type="hidden" name="city" value={location.city} />
      <div className="grid gap-3 sm:grid-cols-[1fr_7rem] sm:items-end">
        <Field id={fid("list")} label="List">
          <NativeSelect id={fid("list")} name="listId" value={listId} onChange={(event) => setListId(event.target.value)} className="w-full">
            {lists.map((list) => (
              <NativeSelectOption key={list.id} value={list.id}>
                {list.name}
              </NativeSelectOption>
            ))}
            <NativeSelectOption value="new">New list…</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field id={fid("quantity")} label={soldByWeight ? "Kilograms" : "Quantity"}>
          <Input id={fid("quantity")} name="quantity" type="number" inputMode="decimal" min={soldByWeight ? 0.1 : 1} step={soldByWeight ? 0.1 : 1} max={999} defaultValue={1} />
        </Field>
      </div>
      {soldByWeight ? <input type="hidden" name="unit" value="kg" /> : null}
      {listId === "new" ? (
        <Field id={fid("name")} label="Name of the new list" error={state.fieldErrors?.newListName}>
          <Input id={fid("name")} name="newListName" defaultValue="Groceries" maxLength={80} />
        </Field>
      ) : null}
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          <ListPlusIcon aria-hidden /> Add to list
        </Button>
      </div>
      <FormMessage state={state} />
      {state.status === "success" && state.existingId ? (
        <Link href={`/shopping-lists/${state.existingId}`} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Open the list
        </Link>
      ) : null}
    </form>
  );
}

/** Adds a product to the comparison kept in this browser (up to four). Works without an account. */
export function CompareButton({ slug, comparePath }: { slug: string; comparePath: string }) {
  const list = parseCompareList(useSyncExternalStore(subscribeCompareList, compareListSnapshot, () => "[]"));
  const selected = list.includes(slug);
  const toggle = () => writeCompareList(selected ? list.filter((item) => item !== slug) : [...list, slug].slice(-COMPARE_LIMIT));
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" onClick={toggle} aria-pressed={selected}>
        <ScaleIcon aria-hidden /> {selected ? "In comparison" : "Compare"}
      </Button>
      {list.length > 0 ? (
        <Link href={`${comparePath}?products=${list.map(encodeURIComponent).join(",")}`} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
          Compare {list.length} product{list.length === 1 ? "" : "s"}
        </Link>
      ) : null}
    </div>
  );
}

/** A one-click action (remove, mark read...) with its hidden fields; errors show under it. */
export function ActionButton({
  action,
  fields,
  label,
  variant = "outline",
  size = "sm",
  accessibleLabel,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  fields: Record<string, string>;
  label: string;
  variant?: "outline" | "ghost" | "link" | "secondary" | "destructive" | "default";
  size?: "sm" | "default";
  accessibleLabel?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, IDLE_FORM_STATE);
  return (
    <form action={dispatch} className="grid gap-1">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button type="submit" variant={variant} size={size} disabled={pending} aria-label={accessibleLabel}>
        {label}
      </Button>
      {state.status === "error" ? <FormMessage state={state} /> : null}
    </form>
  );
}
