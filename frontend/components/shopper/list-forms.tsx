"use client";

import Link from "next/link";
import { useActionState, useRef } from "react";
import { CityChoice } from "@/components/account/city-choice";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IDLE_FORM_STATE } from "@/features/admin/form-state";
import { addCustomItemAction, addProductToListAction, createListAction, removeItemAction, updateItemAction, updateListAction } from "@/features/shopper/actions";
import { formatCalendarDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { LocationTreeCountry } from "@/types/location";
import type { ShoppingListItem } from "@/types/shopper";

export function CreateListForm({ tree, defaultCity }: { tree: LocationTreeCountry[]; defaultCity?: string | undefined }) {
  const fid = useFieldIds("new-list");
  const { state, formAction, pending, onSubmit } = useFormAction(createListAction);
  const errors = state.fieldErrors ?? {};
  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <Field id={fid("name")} label="List name" error={errors.name}>
        <Input id={fid("name")} name="name" required maxLength={80} placeholder="Weekly groceries" aria-describedby={describedBy(fid("name"), { error: errors.name })} />
      </Field>
      <Field id={fid("city")} label="Priced in" error={errors.cityChoice}>
        <CityChoice id={fid("city")} tree={tree} defaultValue={defaultCity} error={errors.cityChoice} />
      </Field>
      <Button type="submit" disabled={pending}>
        {pending ? "Creating…" : "Create list"}
      </Button>
      <FormMessage state={state} className="sm:col-span-3" />
    </form>
  );
}

export function ListSettingsForm({ listId, name, tree, city }: { listId: string; name: string; tree: LocationTreeCountry[]; city: string | undefined }) {
  const fid = useFieldIds("list-settings");
  const { state, formAction, pending, onSubmit } = useFormAction(updateListAction);
  const errors = state.fieldErrors ?? {};
  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
      <input type="hidden" name="listId" value={listId} />
      <Field id={fid("name")} label="List name" error={errors.name}>
        <Input id={fid("name")} name="name" required maxLength={80} defaultValue={name} />
      </Field>
      <Field id={fid("city")} label="Priced in" error={errors.cityChoice}>
        <CityChoice id={fid("city")} tree={tree} defaultValue={city} error={errors.cityChoice} />
      </Field>
      <Button type="submit" variant="outline" disabled={pending}>
        Save
      </Button>
      <FormMessage state={state} className="sm:col-span-3" />
    </form>
  );
}

/** "Add" next to a catalogue search result. */
export function AddProductButton({ listId, productId, productName, soldByWeight }: { listId: string; productId: string; productName: string; soldByWeight: boolean }) {
  const [state, action, pending] = useActionState(addProductToListAction, IDLE_FORM_STATE);
  return (
    <form action={action} className="grid justify-items-end gap-1">
      <input type="hidden" name="listId" value={listId} />
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="quantity" value="1" />
      {soldByWeight ? <input type="hidden" name="unit" value="kg" /> : null}
      <Button type="submit" size="sm" disabled={pending} aria-label={`Add ${productName} to the list`}>
        {state.status === "success" ? "Added" : "Add"}
      </Button>
      {state.status === "error" ? <FormMessage state={state} /> : null}
    </form>
  );
}

export function CustomItemForm({ listId }: { listId: string }) {
  const fid = useFieldIds("custom-item");
  const formRef = useRef<HTMLFormElement>(null);
  const { state, formAction, pending, onSubmit } = useFormAction(async (previous, formData) => {
    const result = await addCustomItemAction(previous, formData);
    if (result.status === "success") formRef.current?.reset();
    return result;
  });
  const errors = state.fieldErrors ?? {};
  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="grid gap-3">
      <input type="hidden" name="listId" value={listId} />
      <div className="grid gap-3 sm:grid-cols-[1fr_6rem_7rem]">
        <Field id={fid("name")} label="Item" error={errors.customName}>
          <Input id={fid("name")} name="customName" required maxLength={120} placeholder="Birthday candles" />
        </Field>
        <Field id={fid("quantity")} label="Quantity" error={errors.quantity}>
          <Input id={fid("quantity")} name="quantity" type="number" inputMode="decimal" min={0.1} step="any" max={999} defaultValue={1} />
        </Field>
        <Field id={fid("unit")} label="Unit" optional error={errors.unit}>
          <Input id={fid("unit")} name="unit" maxLength={20} placeholder="pack" />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={fid("brand")} label="Preferred brand" optional>
          <Input id={fid("brand")} name="preferredBrand" maxLength={80} />
        </Field>
        <Field id={fid("notes")} label="Notes" optional>
          <Input id={fid("notes")} name="notes" maxLength={300} />
        </Field>
      </div>
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          Add item
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

function unitLabel(item: ShoppingListItem): string {
  if (item.kind === "custom") return item.unit ?? "";
  if (item.unit === "kg" || item.unit === "lb") return item.unit;
  return "";
}

/** One line of a list: bought, quantity, notes, the cheapest current price, remove. */
export function ListItemRow({ listId, item, currencyCode }: { listId: string; item: ShoppingListItem; currencyCode: string | null }) {
  const fid = useFieldIds(`item-${item.id}`);
  const [state, update, updating] = useActionState(updateItemAction, IDLE_FORM_STATE);
  const [removeState, remove, removing] = useActionState(removeItemAction, IDLE_FORM_STATE);
  const purchasedRef = useRef<HTMLFormElement>(null);
  const byWeight = item.unit === "kg" || item.unit === "lb";
  return (
    <li className={cn("grid gap-3 rounded-xl border p-4", item.purchased && "bg-muted/40")}>
      <div className="flex flex-wrap items-start gap-3">
        <form ref={purchasedRef} action={update} className="pt-0.5">
          <input type="hidden" name="listId" value={listId} />
          <input type="hidden" name="itemId" value={item.id} />
          <input type="hidden" name="purchasedShown" value="1" />
          <input
            id={fid("bought")}
            type="checkbox"
            name="purchased"
            defaultChecked={item.purchased}
            onChange={() => purchasedRef.current?.requestSubmit()}
            className="size-5 accent-primary"
            aria-label={`Bought: ${item.name}`}
          />
        </form>
        <div className="min-w-0 flex-1">
          <p className={cn("font-medium", item.purchased && "text-muted-foreground line-through")}>
            {item.product ? (
              <Link href={item.product.path} className="underline-offset-4 hover:underline">
                {item.name}
              </Link>
            ) : (
              item.name
            )}{" "}
            {item.kind === "custom" ? <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs font-normal text-muted-foreground">Not in the catalogue</span> : null}
          </p>
          {item.preferredBrand || item.notes ? (
            <p className="text-sm text-muted-foreground">{[item.preferredBrand ? `Brand: ${item.preferredBrand}` : null, item.notes].filter(Boolean).join(" · ")}</p>
          ) : null}
          {item.purchased ? null : item.cheapest && currencyCode ? (
            <p className="mt-1 text-sm">
              <span className="font-semibold">{formatMoney(item.cheapest.costMinor, currencyCode)}</span> cheapest at {item.cheapest.offer.retailer.name}
              {item.cheapest.offer.store ? `, ${item.cheapest.offer.store.name}` : ""}
              {item.cheapest.offer.expiryDate ? ` · until ${formatCalendarDate(item.cheapest.offer.expiryDate)}` : ""}
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              {item.kind === "custom" ? "Not priced: not a catalogue product." : "No verified price right now: not counted in the estimate."}
            </p>
          )}
        </div>
        <form action={update} className="flex items-end gap-2">
          <input type="hidden" name="listId" value={listId} />
          <input type="hidden" name="itemId" value={item.id} />
          <div className="grid gap-1">
            <label htmlFor={fid("quantity")} className="text-xs text-muted-foreground">
              {byWeight ? `Quantity (${item.unit})` : "Quantity"}
            </label>
            <Input
              id={fid("quantity")}
              name="quantity"
              type="number"
              inputMode="decimal"
              min={byWeight || item.kind === "custom" ? 0.1 : 1}
              step={byWeight || item.kind === "custom" ? "any" : 1}
              max={999}
              defaultValue={item.quantity}
              className="h-8 w-20"
            />
          </div>
          {unitLabel(item) && !byWeight ? <span className="pb-1.5 text-sm text-muted-foreground">{unitLabel(item)}</span> : null}
          <Button type="submit" size="sm" variant="outline" disabled={updating} aria-label={`Save the quantity of ${item.name}`}>
            Save
          </Button>
        </form>
        <form action={remove}>
          <input type="hidden" name="listId" value={listId} />
          <input type="hidden" name="itemId" value={item.id} />
          <Button type="submit" size="sm" variant="ghost" disabled={removing} aria-label={`Remove ${item.name}`}>
            Remove
          </Button>
        </form>
      </div>
      {state.status === "error" ? <FormMessage state={state} /> : null}
      {removeState.status === "error" ? <FormMessage state={removeState} /> : null}
    </li>
  );
}
