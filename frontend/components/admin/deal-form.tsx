"use client";

import { TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { createDealAction, updateDealAction } from "@/features/admin/deal-actions";
import type { AdminCountry, AdminDeal } from "@/types/admin";
import { DEAL_SCOPE_LABELS, type DealScope, PROMOTION_LABELS, type PromotionType } from "@/types/deals";

export interface DealFormProduct {
  id: string;
  displayName: string;
  size: string | null;
  soldBy: string;
  countryCodes: string[];
}

/** The flyer an offer is taken from: its retailer, area, dates and link are the defaults. */
export interface DealFormFlyer {
  id: string;
  title: string;
  retailerId: string;
  scope: DealScope;
  storeId: string | null;
  cityId: string | null;
  regionId: string | null;
  startDate: string;
  expiryDate: string;
  flyerUrl: string;
  pageCount: number;
}

interface DealFormProps {
  product: DealFormProduct;
  deal?: AdminDeal;
  /** New offer taken from a flyer, or the flyer of the deal being edited. */
  flyer?: DealFormFlyer;
  retailers: { id: string; name: string; countryCode: string }[];
  stores: { id: string; name: string; retailerId: string; city: string }[];
  countries: AdminCountry[];
  /** Data reviewers and admins may publish what they enter (after checking it against the source). */
  canReview: boolean;
}

/** "3.99" from minor units (for editing). */
function decimal(minor: number | null | undefined): string {
  return minor === null || minor === undefined ? "" : (minor / 100).toFixed(2);
}

function a11y(id: string, error: string | undefined, hint?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(id, { hint, error }) };
}

const SCOPES: DealScope[] = ["store", "city", "region", "national"];

/**
 * Enter or edit a deal by hand (spec 21.7). Every price needs its source, dates are the store's
 * own (left empty when not stated) and the API computes the discount; nothing is estimated.
 */
export function DealForm({ product, deal, flyer, retailers, stores, countries, canReview }: DealFormProps) {
  const fid = useFieldIds("deal");
  const editing = !!deal;
  const { state, formAction, pending, onSubmit } = useFormAction(editing ? updateDealAction : createDealAction);
  const errors = state.fieldErrors ?? {};
  const choices = retailers.filter((retailer) => product.countryCodes.includes(retailer.countryCode));
  const [retailerId, setRetailerId] = useState(deal?.retailer.id ?? flyer?.retailerId ?? (choices.length === 1 ? choices[0]!.id : ""));
  const [scope, setScope] = useState<DealScope>(deal?.scope ?? flyer?.scope ?? "store");
  // A new offer from a flyer starts with the flyer's place, dates and link.
  const fromFlyer = !deal ? flyer : undefined;
  const [promotionType, setPromotionType] = useState<PromotionType>(deal?.promotionType ?? "sale");
  const retailer = choices.find((choice) => choice.id === retailerId);
  const country = countries.find((candidate) => candidate.code === retailer?.countryCode);
  const retailerStores = stores.filter((store) => store.retailerId === retailerId);
  const byWeight = product.soldBy === "weight";
  const currency = country?.currencyCode ?? "";
  const regionLabel = country?.regionLabel.toLowerCase() ?? "province or state";

  const hints = {
    retailer: choices.length === 0 ? "No retailer sells in this product's countries yet." : "Only retailers in the countries where this product is sold are listed.",
    scope: "Use “one store” unless the source says the price applies to all the retailer's stores in an area.",
    salePrice:
      promotionType === "multi_buy" ? "The total for the bundle, e.g. 5.00 for “2 for $5”." : byWeight ? "The price per kg or per lb, as advertised." : "The price you pay, as advertised.",
    regularPrice:
      promotionType === "multi_buy"
        ? "The regular price of one item, if the source shows it. Leave empty otherwise: no discount is shown then."
        : "The regular shelf price, if the source shows it. Leave empty otherwise: no discount is shown then.",
    conditions:
      promotionType === "member_price" ? "Required: who gets this price, e.g. “PC Optimum members”." : "Limits or conditions, e.g. “Limit 4”. Optional.",
    dates: "As printed by the retailer, in the store's time zone. Leave empty when not stated: we never guess dates.",
    source: "Where the offer was seen: the link to the flyer or product page, and/or a note (e.g. “in-store shelf tag, Nov 25”).",
    title: "Shown on the deal card, e.g. “Weekly flyer special”.",
  };

  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-6">
      <input type="hidden" name="productId" value={product.id} />
      {deal ? <input type="hidden" name="dealId" value={deal.id} /> : null}
      {flyer ? <input type="hidden" name="flyerId" value={flyer.id} /> : null}
      <FormMessage state={state} />
      {state.existingId ? (
        <p className="text-sm">
          <Link href={`/admin/deals/${state.existingId}`} className="font-medium text-primary underline-offset-4 hover:underline">
            Open the deal already entered
          </Link>
        </p>
      ) : null}

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">Where</legend>
        <Field id={fid("retailer")} label="Retailer" hint={hints.retailer} error={errors.retailerId}>
          <NativeSelect
            id={fid("retailer")}
            name="retailerId"
            value={retailerId}
            onChange={(event) => setRetailerId(event.target.value)}
            className="w-full"
            {...a11y(fid("retailer"), errors.retailerId, hints.retailer)}
          >
            <NativeSelectOption value="">Choose a retailer</NativeSelectOption>
            {choices.map((choice) => (
              <NativeSelectOption key={choice.id} value={choice.id}>
                {choice.name} ({choice.countryCode})
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field id={fid("scope")} label="The price applies to" hint={hints.scope} error={errors.scope}>
          <NativeSelect
            id={fid("scope")}
            name="scope"
            value={scope}
            onChange={(event) => setScope(event.target.value as DealScope)}
            className="w-full"
            {...a11y(fid("scope"), errors.scope, hints.scope)}
          >
            {SCOPES.map((value) => (
              <NativeSelectOption key={value} value={value}>
                {DEAL_SCOPE_LABELS[value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        {scope === "store" ? (
          <Field id={fid("store")} label="Store" error={errors.storeId}>
            <NativeSelect
              id={fid("store")}
              name="storeId"
              defaultValue={deal?.store?.id ?? fromFlyer?.storeId ?? ""}
              key={retailerId}
              className="w-full"
              {...a11y(fid("store"), errors.storeId)}
            >
              <NativeSelectOption value="">{retailer ? "Choose a store" : "Choose the retailer first"}</NativeSelectOption>
              {retailerStores.map((store) => (
                <NativeSelectOption key={store.id} value={store.id}>
                  {store.name} ({store.city})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
        {scope === "city" ? (
          <Field id={fid("city")} label="City" error={errors.cityId}>
            <NativeSelect id={fid("city")} name="cityId" defaultValue={deal?.cities[0]?.id ?? fromFlyer?.cityId ?? ""} className="w-full" {...a11y(fid("city"), errors.cityId)}>
              <NativeSelectOption value="">{country ? "Choose a city" : "Choose the retailer first"}</NativeSelectOption>
              {country?.regions.flatMap((region) =>
                region.cities.map((city) => (
                  <NativeSelectOption key={city.id} value={city.id}>
                    {city.name}, {region.name}
                  </NativeSelectOption>
                )),
              )}
            </NativeSelect>
          </Field>
        ) : null}
        {scope === "region" ? (
          <Field id={fid("region")} label={country ? country.regionLabel : "Province or state"} error={errors.regionId}>
            <NativeSelect id={fid("region")} name="regionId" defaultValue={deal?.region?.id ?? fromFlyer?.regionId ?? ""} className="w-full" {...a11y(fid("region"), errors.regionId)}>
              <NativeSelectOption value="">{country ? `Choose a ${regionLabel}` : "Choose the retailer first"}</NativeSelectOption>
              {country?.regions.map((region) => (
                <NativeSelectOption key={region.id} value={region.id}>
                  {region.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">Price{currency ? ` (${currency})` : ""}</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={fid("type")} label="Type of offer" error={errors.promotionType}>
            <NativeSelect
              id={fid("type")}
              name="promotionType"
              value={promotionType}
              onChange={(event) => setPromotionType(event.target.value as PromotionType)}
              className="w-full"
              {...a11y(fid("type"), errors.promotionType)}
            >
              {(Object.keys(PROMOTION_LABELS) as PromotionType[])
                .filter((type) => !(byWeight && type === "multi_buy"))
                .map((type) => (
                  <NativeSelectOption key={type} value={type}>
                    {PROMOTION_LABELS[type]}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </Field>
          {byWeight ? (
            <Field id={fid("unit")} label="Priced per" error={errors.priceUnit}>
              <NativeSelect id={fid("unit")} name="priceUnit" defaultValue={deal?.priceUnit ?? "kg"} className="w-full" {...a11y(fid("unit"), errors.priceUnit)}>
                <NativeSelectOption value="kg">kg</NativeSelectOption>
                <NativeSelectOption value="lb">lb</NativeSelectOption>
              </NativeSelect>
            </Field>
          ) : promotionType === "multi_buy" ? (
            <Field id={fid("quantity")} label="Items in the bundle" error={errors.multiBuyQuantity}>
              <Input
                id={fid("quantity")}
                name="multiBuyQuantity"
                type="number"
                inputMode="numeric"
                min={2}
                max={99}
                defaultValue={deal?.multiBuyQuantity ?? 2}
                {...a11y(fid("quantity"), errors.multiBuyQuantity)}
              />
            </Field>
          ) : null}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id={fid("sale")}
            label={promotionType === "multi_buy" ? "Bundle price" : promotionType === "member_price" ? "Member price" : "Sale price"}
            hint={hints.salePrice}
            error={errors.salePrice}
          >
            <Input
              id={fid("sale")}
              name="salePrice"
              inputMode="decimal"
              autoComplete="off"
              placeholder="3.99"
              defaultValue={decimal(deal?.salePriceMinor)}
              {...a11y(fid("sale"), errors.salePrice, hints.salePrice)}
            />
          </Field>
          <Field id={fid("regular")} label="Regular price" optional hint={hints.regularPrice} error={errors.regularPrice}>
            <Input
              id={fid("regular")}
              name="regularPrice"
              inputMode="decimal"
              autoComplete="off"
              placeholder="5.49"
              defaultValue={decimal(deal?.regularPriceMinor)}
              {...a11y(fid("regular"), errors.regularPrice, hints.regularPrice)}
            />
          </Field>
        </div>
        <Field id={fid("conditions")} label="Conditions" optional={promotionType !== "member_price"} hint={hints.conditions} error={errors.conditions}>
          <Input id={fid("conditions")} name="conditions" maxLength={200} defaultValue={deal?.conditions ?? ""} {...a11y(fid("conditions"), errors.conditions, hints.conditions)} />
        </Field>
        {state.confirmationRequired === "large_discount" ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-50 p-3 dark:bg-amber-950/20">
            <CheckboxField
              id={fid("confirm")}
              name="confirmLargeDiscount"
              label={
                <span className="inline-flex items-center gap-1.5">
                  <TriangleAlertIcon className="size-4" aria-hidden /> I checked both prices against the source; this discount is real.
                </span>
              }
            />
          </div>
        ) : null}
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">Dates</legend>
        <p className="text-sm text-muted-foreground">{hints.dates}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={fid("start")} label="First day" optional error={errors.startDate}>
            <Input id={fid("start")} name="startDate" type="date" defaultValue={deal ? (deal.startDate ?? "") : (fromFlyer?.startDate ?? "")} {...a11y(fid("start"), errors.startDate)} />
          </Field>
          <Field id={fid("expiry")} label="Last day" optional error={errors.expiryDate}>
            <Input id={fid("expiry")} name="expiryDate" type="date" defaultValue={deal ? (deal.expiryDate ?? "") : (fromFlyer?.expiryDate ?? "")} {...a11y(fid("expiry"), errors.expiryDate)} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">Description</legend>
        <Field id={fid("title")} label="Headline" optional hint={hints.title} error={errors.title}>
          <Input id={fid("title")} name="title" maxLength={120} defaultValue={deal?.title ?? ""} {...a11y(fid("title"), errors.title, hints.title)} />
        </Field>
        <Field id={fid("description")} label="Details" optional error={errors.description}>
          <Textarea id={fid("description")} name="description" maxLength={1000} rows={3} defaultValue={deal?.description ?? ""} {...a11y(fid("description"), errors.description)} />
        </Field>
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">Source</legend>
        <p className="text-sm text-muted-foreground">{hints.source}</p>
        <Field id={fid("url")} label="Link to the offer" optional error={errors.sourceUrl}>
          <Input
            id={fid("url")}
            name="sourceUrl"
            type="url"
            inputMode="url"
            placeholder="https://"
            defaultValue={deal ? (deal.source.sourceUrl ?? "") : (fromFlyer?.flyerUrl ?? "")}
            {...a11y(fid("url"), errors.sourceUrl)}
          />
        </Field>
        {flyer ? (
          <Field
            id={fid("flyerPage")}
            label={`Page in “${flyer.title}”`}
            optional
            hint={flyer.pageCount > 0 ? `The flyer has ${flyer.pageCount} page${flyer.pageCount === 1 ? "" : "s"}.` : "The page where the offer is printed, if known."}
            error={errors.flyerPage}
          >
            <Input
              id={fid("flyerPage")}
              name="flyerPage"
              type="number"
              inputMode="numeric"
              min={1}
              max={flyer.pageCount > 0 ? flyer.pageCount : 500}
              defaultValue={deal?.source.flyer?.page ?? ""}
              className="max-w-32"
              {...a11y(fid("flyerPage"), errors.flyerPage)}
            />
          </Field>
        ) : null}
        <Field id={fid("note")} label="Note on the source" optional error={errors.sourceNote}>
          <Textarea id={fid("note")} name="sourceNote" maxLength={500} rows={2} defaultValue={deal?.source.note ?? ""} {...a11y(fid("note"), errors.sourceNote)} />
        </Field>
      </fieldset>

      {canReview ? (
        <CheckboxField
          id={fid("publish")}
          name="publish"
          label="Publish now: I checked the price, dates and conditions against the source."
          hint={
            editing && deal.status !== "pending_review"
              ? "Leave unchecked to send the changed deal back to the review queue (it leaves the website until approved)."
              : "Leave unchecked to put the deal in the review queue."
          }
        />
      ) : (
        <p className="text-sm text-muted-foreground">
          {editing && deal.status !== "pending_review"
            ? "Saving sends this deal back to the review queue: it leaves the website until a data reviewer approves it."
            : "A data reviewer checks every deal against its source before it is published."}
        </p>
      )}

      <div>
        <Button type="submit" disabled={pending || choices.length === 0}>
          {pending ? "Saving…" : editing ? "Save changes" : "Save deal"}
        </Button>
      </div>
    </form>
  );
}
