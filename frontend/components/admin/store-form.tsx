"use client";

import { useMemo, useState } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { OpeningHoursFields } from "@/components/admin/opening-hours-fields";
import { useFormAction } from "@/components/admin/use-form-action";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { createStoreAction, updateStoreAction } from "@/features/admin/store-actions";
import { slugify } from "@/lib/slug";
import type { AdminCountry, AdminStore } from "@/types/admin";

export interface RetailerOption {
  id: string;
  name: string;
  countryCode: string;
  archived: boolean;
}

interface StoreFormProps {
  store?: AdminStore;
  retailers: RetailerOption[];
  locations: AdminCountry[];
  /** Pre-selected retailer for "Add store" links from a retailer page. */
  defaultRetailerId?: string;
}

function a11y(id: string, error: string | undefined, hint?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(id, { hint, error }) };
}

/**
 * Create or edit a store. The store's country and province/state always follow the chosen city;
 * the API re-checks the city against the retailer's country, the postal code against the city
 * and the coordinates against the city centre.
 */
export function StoreForm({ store, retailers, locations, defaultRetailerId }: StoreFormProps) {
  const fid = useFieldIds("store");
  const editing = !!store;
  const { state, formAction, pending, onSubmit } = useFormAction(editing ? updateStoreAction : createStoreAction);
  const errors = state.fieldErrors ?? {};

  const initialRetailerId = store?.retailer.id ?? (retailers.some((r) => r.id === defaultRetailerId) ? defaultRetailerId : "") ?? "";
  const [retailerId, setRetailerId] = useState(initialRetailerId);
  const [name, setName] = useState(store?.name ?? "");
  const retailer = retailers.find((candidate) => candidate.id === retailerId);
  const country = locations.find((candidate) => candidate.code === retailer?.countryCode);
  const cityOptions = useMemo(() => country?.regions.filter((region) => region.cities.length > 0) ?? [], [country]);
  const firstCityId = cityOptions[0]?.cities[0]?.id ?? "";
  const [cityId, setCityId] = useState(store?.city.id ?? firstCityId);
  const effectiveCityId = cityOptions.some((region) => region.cities.some((city) => city.id === cityId)) ? cityId : firstCityId;
  const city = cityOptions.flatMap((region) => region.cities).find((candidate) => candidate.id === effectiveCityId);

  const postalLabel = country?.postalCode.label ?? "Postal code";
  const hints = {
    slug: editing ? "Changing it changes the store's public link." : `Leave empty to use “${slugify(name) || "generated-from-the-name"}”.`,
    city: "Only cities in the retailer's country are listed.",
    postal: country?.postalCode.example ? `For example ${country.postalCode.example}.` : undefined,
    coordinates: "Decimal degrees, e.g. 43.6426 and -79.3871. Used later for distance. Leave empty if unknown.",
    timezone: city ? `Leave empty to use the city's time zone (${city.timezone}).` : "Leave empty to use the city's time zone.",
  };

  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-6">
      {store ? <input type="hidden" name="storeId" value={store.id} /> : null}
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("retailer")} label="Retailer" error={errors.retailerId}>
          <NativeSelect
            id={fid("retailer")}
            name="retailerId"
            required
            value={retailerId}
            onChange={(event) => setRetailerId(event.target.value)}
            className="w-full"
            {...a11y(fid("retailer"), errors.retailerId)}
          >
            <NativeSelectOption value="" disabled>
              Choose a retailer
            </NativeSelectOption>
            {retailers.map((option) => (
              <NativeSelectOption key={option.id} value={option.id} disabled={option.archived && option.id !== store?.retailer.id}>
                {option.name} ({option.countryCode}){option.archived ? " (archived)" : ""}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field id={fid("city")} label="City" hint={hints.city} error={errors.cityId}>
          <NativeSelect
            id={fid("city")}
            name="cityId"
            required
            value={effectiveCityId}
            onChange={(event) => setCityId(event.target.value)}
            disabled={!retailer || cityOptions.length === 0}
            className="w-full"
            {...a11y(fid("city"), errors.cityId, hints.city)}
          >
            {cityOptions.length === 0 ? <NativeSelectOption value="">No cities available</NativeSelectOption> : null}
            {cityOptions.map((region) => (
              <NativeSelectOptGroup key={region.id} label={region.name}>
                {region.cities.map((option) => (
                  <NativeSelectOption key={option.id} value={option.id}>
                    {option.name}
                    {option.enabled && region.enabled && country?.enabled ? "" : " (not live yet)"}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("name")} label="Store name" error={errors.name}>
          <Input
            id={fid("name")}
            name="name"
            required
            minLength={2}
            maxLength={150}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. No Frills Queen St West"
            {...a11y(fid("name"), errors.name)}
          />
        </Field>
        <Field id={fid("slug")} label="URL name" optional hint={hints.slug} error={errors.slug}>
          <Input
            id={fid("slug")}
            name="slug"
            defaultValue={store?.slug ?? ""}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={120}
            {...a11y(fid("slug"), errors.slug, hints.slug)}
          />
        </Field>
      </div>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 text-sm font-semibold">Address</legend>
        <Field id={fid("line1")} label="Street address" error={errors.addressLine1}>
          <Input
            id={fid("line1")}
            name="addressLine1"
            required
            maxLength={200}
            autoComplete="off"
            defaultValue={store?.address.line1 ?? ""}
            {...a11y(fid("line1"), errors.addressLine1)}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={fid("line2")} label="Unit, suite or mall" optional error={errors.addressLine2}>
            <Input id={fid("line2")} name="addressLine2" maxLength={200} defaultValue={store?.address.line2 ?? ""} {...a11y(fid("line2"), errors.addressLine2)} />
          </Field>
          <Field id={fid("postal")} label={postalLabel} hint={hints.postal} error={errors.postalCode}>
            <Input
              id={fid("postal")}
              name="postalCode"
              required
              maxLength={12}
              autoComplete="off"
              defaultValue={store?.address.postalCode ?? ""}
              {...a11y(fid("postal"), errors.postalCode, hints.postal)}
            />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id={fid("latitude")} label="Latitude" optional hint={hints.coordinates} error={errors.latitude ?? errors.coordinates}>
            <Input
              id={fid("latitude")}
              name="latitude"
              inputMode="decimal"
              defaultValue={store?.coordinates?.latitude ?? ""}
              {...a11y(fid("latitude"), errors.latitude ?? errors.coordinates, hints.coordinates)}
            />
          </Field>
          <Field id={fid("longitude")} label="Longitude" optional error={errors.longitude}>
            <Input
              id={fid("longitude")}
              name="longitude"
              inputMode="decimal"
              defaultValue={store?.coordinates?.longitude ?? ""}
              {...a11y(fid("longitude"), errors.longitude)}
            />
          </Field>
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("phone")} label="Phone" optional error={errors.phone}>
          <Input id={fid("phone")} name="phone" type="tel" defaultValue={store?.phone ?? ""} placeholder="416-555-0123" {...a11y(fid("phone"), errors.phone)} />
        </Field>
        <Field id={fid("website")} label="Store page on the retailer's website" optional error={errors.websiteUrl}>
          <Input
            id={fid("website")}
            name="websiteUrl"
            type="url"
            placeholder="https://"
            defaultValue={store?.websiteUrl ?? ""}
            {...a11y(fid("website"), errors.websiteUrl)}
          />
        </Field>
        <Field id={fid("number")} label="Retailer's store number" optional error={errors.externalStoreId}>
          <Input
            id={fid("number")}
            name="externalStoreId"
            maxLength={64}
            defaultValue={store?.externalStoreId ?? ""}
            {...a11y(fid("number"), errors.externalStoreId)}
          />
        </Field>
        <Field id={fid("timezone")} label="Time zone" optional hint={hints.timezone} error={errors.timezone}>
          <Input
            id={fid("timezone")}
            name="timezone"
            maxLength={64}
            placeholder={city?.timezone ?? "America/Toronto"}
            defaultValue={store && city && store.timezone !== city.timezone ? store.timezone : ""}
            {...a11y(fid("timezone"), errors.timezone, hints.timezone)}
          />
        </Field>
      </div>

      <OpeningHoursFields periods={store?.hours?.periods ?? []} verified={store?.hours?.verified ?? false} error={errors.hours} />

      <CheckboxField
        id={fid("enabled")}
        name="enabled"
        label="Show on the website"
        hint={
          store?.archived
            ? "Restore the store before showing it again."
            : "The store appears publicly only when it, its retailer and its city are all enabled."
        }
        defaultChecked={store?.enabled ?? false}
        disabled={store?.archived}
      />

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Create store"}
        </Button>
      </div>
    </form>
  );
}
