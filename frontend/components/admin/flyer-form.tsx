"use client";

import { useState } from "react";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { createFlyerAction, updateFlyerAction } from "@/features/admin/flyer-actions";
import type { AdminCountry } from "@/types/admin";
import { DEAL_SCOPE_LABELS, type DealScope } from "@/types/deals";
import type { AdminFlyer } from "@/types/flyers";

export interface FlyerSourceOption {
  id: string;
  name: string;
  retailerId: string;
  permissionStatus: string;
  /** Approved with redistribution: the flyer's pages may be shown. */
  redistributionAllowed: boolean;
}

interface FlyerFormProps {
  flyer?: AdminFlyer;
  retailers: { id: string; name: string; countryCode: string }[];
  stores: { id: string; name: string; retailerId: string; city: string }[];
  countries: AdminCountry[];
  sources: FlyerSourceOption[];
}

function a11y(id: string, error: string | undefined, hint?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(id, { hint, error }) };
}

const SCOPES: DealScope[] = ["city", "region", "national", "store"];

const FLYER_SCOPE_LABELS: Record<DealScope, string> = {
  ...DEAL_SCOPE_LABELS,
  store: "One store only",
};

/**
 * Record a retailer's weekly flyer (spec 11.1): where it applies, its dates as printed and the
 * link to the original. Its source decides whether page images may be shown.
 */
export function FlyerForm({ flyer, retailers, stores, countries, sources }: FlyerFormProps) {
  const fid = useFieldIds("flyer");
  const editing = !!flyer;
  const { state, formAction, pending, onSubmit } = useFormAction(editing ? updateFlyerAction : createFlyerAction);
  const errors = state.fieldErrors ?? {};
  const [retailerId, setRetailerId] = useState(flyer?.retailer.id ?? (retailers.length === 1 ? retailers[0]!.id : ""));
  const [scope, setScope] = useState<DealScope>(flyer?.scope ?? "city");
  const [sourceId, setSourceId] = useState(flyer?.source?.id ?? "");
  const retailer = retailers.find((choice) => choice.id === retailerId) ?? (flyer ? { id: flyer.retailer.id, name: flyer.retailer.name, countryCode: flyer.retailer.countryCode } : undefined);
  const country = countries.find((candidate) => candidate.code === retailer?.countryCode);
  const retailerStores = stores.filter((store) => store.retailerId === retailerId);
  const retailerSources = sources.filter((source) => source.retailerId === retailerId);
  const chosenSource = retailerSources.find((source) => source.id === sourceId);
  const regionLabel = country?.regionLabel.toLowerCase() ?? "province or state";

  const hints = {
    scope: "Where the flyer applies, as the retailer says: usually all its stores in a city or province.",
    title: "As it appears on the website, e.g. “Weekly flyer” or “Holiday flyer”.",
    flyerUrl: "The flyer on the retailer's own website. It is always linked so shoppers can open the original.",
    documentUrl: "An authorised copy (e.g. the retailer's PDF). It is linked only when the source permits it.",
    dates: "As printed on the flyer, in the store's time zone. Weekly flyers usually run 7 days.",
    source: chosenSource
      ? chosenSource.redistributionAllowed
        ? "This source's approved permission allows showing the flyer pages."
        : "This source's permission does not allow showing the flyer pages: only the details and the link are shown."
      : "Without a source, only the flyer's details and the link to the original are shown. Page images need a source whose permission a super admin approved for publishing.",
  };

  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-6">
      {flyer ? <input type="hidden" name="flyerId" value={flyer.id} /> : null}
      <FormMessage state={state} />

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">Flyer</legend>
        {editing ? (
          <p className="text-sm">
            <span className="text-muted-foreground">Retailer:</span> <span className="font-medium">{flyer.retailer.name}</span>
          </p>
        ) : (
          <Field id={fid("retailer")} label="Retailer" error={errors.retailerId}>
            <NativeSelect
              id={fid("retailer")}
              name="retailerId"
              value={retailerId}
              onChange={(event) => {
                setRetailerId(event.target.value);
                setSourceId("");
              }}
              className="w-full"
              {...a11y(fid("retailer"), errors.retailerId)}
            >
              <NativeSelectOption value="">Choose a retailer</NativeSelectOption>
              {retailers.map((choice) => (
                <NativeSelectOption key={choice.id} value={choice.id}>
                  {choice.name} ({choice.countryCode})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field id={fid("title")} label="Title" hint={hints.title} error={errors.title}>
          <Input id={fid("title")} name="title" maxLength={120} required defaultValue={flyer?.title ?? "Weekly flyer"} {...a11y(fid("title"), errors.title, hints.title)} />
        </Field>
        <Field id={fid("url")} label="Link to the original flyer" hint={hints.flyerUrl} error={errors.flyerUrl}>
          <Input
            id={fid("url")}
            name="flyerUrl"
            type="url"
            inputMode="url"
            placeholder="https://"
            required
            defaultValue={flyer?.flyerUrl ?? ""}
            {...a11y(fid("url"), errors.flyerUrl, hints.flyerUrl)}
          />
        </Field>
        <Field id={fid("document")} label="Authorised document" optional hint={hints.documentUrl} error={errors.documentUrl}>
          <Input
            id={fid("document")}
            name="documentUrl"
            type="url"
            inputMode="url"
            placeholder="https://"
            defaultValue={flyer?.documentUrl ?? ""}
            {...a11y(fid("document"), errors.documentUrl, hints.documentUrl)}
          />
        </Field>
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">Where it applies</legend>
        <Field id={fid("scope")} label="The flyer applies to" hint={hints.scope} error={errors.scope}>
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
                {FLYER_SCOPE_LABELS[value]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        {scope === "store" ? (
          <Field id={fid("store")} label="Store" error={errors.storeId}>
            <NativeSelect id={fid("store")} name="storeId" defaultValue={flyer?.store?.id ?? ""} key={retailerId} className="w-full" {...a11y(fid("store"), errors.storeId)}>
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
            <NativeSelect id={fid("city")} name="cityId" defaultValue={flyer?.scope === "city" ? (flyer.cities[0]?.id ?? "") : ""} className="w-full" {...a11y(fid("city"), errors.cityId)}>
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
            <NativeSelect id={fid("region")} name="regionId" defaultValue={flyer?.region?.id ?? ""} className="w-full" {...a11y(fid("region"), errors.regionId)}>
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
        <legend className="px-1 font-semibold">Dates</legend>
        <p className="text-sm text-muted-foreground">{hints.dates}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={fid("start")} label="First day" error={errors.startDate}>
            <Input id={fid("start")} name="startDate" type="date" required defaultValue={flyer?.startDate ?? ""} {...a11y(fid("start"), errors.startDate)} />
          </Field>
          <Field id={fid("expiry")} label="Last day" error={errors.expiryDate}>
            <Input id={fid("expiry")} name="expiryDate" type="date" required defaultValue={flyer?.expiryDate ?? ""} {...a11y(fid("expiry"), errors.expiryDate)} />
          </Field>
        </div>
      </fieldset>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">Source and permission</legend>
        <Field id={fid("source")} label="Source" optional hint={hints.source} error={errors.sourceId}>
          <NativeSelect
            id={fid("source")}
            name="sourceId"
            value={sourceId}
            onChange={(event) => setSourceId(event.target.value)}
            className="w-full"
            {...a11y(fid("source"), errors.sourceId, hints.source)}
          >
            <NativeSelectOption value="">{retailer ? "No source (details and link only)" : "Choose the retailer first"}</NativeSelectOption>
            {retailerSources.map((source) => (
              <NativeSelectOption key={source.id} value={source.id}>
                {source.name} ({source.redistributionAllowed ? "pages may be shown" : `permission ${source.permissionStatus}, no pages`})
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field id={fid("notes")} label="Internal notes" optional error={errors.notes}>
          <Textarea id={fid("notes")} name="notes" rows={2} maxLength={1000} defaultValue={flyer?.notes ?? ""} {...a11y(fid("notes"), errors.notes)} />
        </Field>
      </fieldset>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Save as draft"}
        </Button>
      </div>
    </form>
  );
}
