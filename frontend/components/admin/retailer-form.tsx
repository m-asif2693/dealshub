"use client";

import { useState } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFormAction } from "@/components/admin/use-form-action";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { createRetailerAction, updateRetailerAction } from "@/features/admin/retailer-actions";
import { slugify } from "@/lib/slug";
import {
  ADMIN_SETTABLE_INTEGRATION_STATUSES,
  type AdminRetailer,
  INTEGRATION_STATUS_LABELS,
  type IntegrationStatus,
} from "@/types/admin";

export interface CountryOption {
  code: string;
  name: string;
  enabled: boolean;
}

interface RetailerFormProps {
  retailer?: AdminRetailer;
  countries: CountryOption[];
}

const SYSTEM_STATUSES: IntegrationStatus[] = ["approved", "integrated"];

/** Create or edit a retailer. The API validates everything again and derives the currency. */
export function RetailerForm({ retailer, countries }: RetailerFormProps) {
  const fid = useFieldIds("retailer");
  const editing = !!retailer;
  const { state, formAction, pending, onSubmit } = useFormAction(editing ? updateRetailerAction : createRetailerAction);
  const [name, setName] = useState(retailer?.name ?? "");
  const errors = state.fieldErrors ?? {};
  const countryLocked = editing && retailer.storeCount > 0;
  const systemStatus = retailer && SYSTEM_STATUSES.includes(retailer.integrationStatus) ? retailer.integrationStatus : null;

  const hints = {
    slug: editing
      ? "Changing it changes public links to this retailer."
      : `Used in links. Leave empty to use “${slugify(name) || "generated-from-the-name"}”.`,
    country: countryLocked
      ? "The country cannot change while the retailer has stores."
      : "Prices for this retailer will always be in this country's currency.",
    integration: "Where we are in getting permission to use this retailer's data. Listing a retailer here is not permission.",
    enabled: retailer?.archived ? "Restore the retailer before showing it again." : "Disabled retailers and their stores are hidden from the public site.",
  };

  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-6">
      {retailer ? <input type="hidden" name="retailerId" value={retailer.id} /> : null}
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("name")} label="Name" error={errors.name}>
          <Input
            id={fid("name")}
            name="name"
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy(fid("name"), { error: errors.name })}
          />
        </Field>
        <Field id={fid("slug")} label="URL name" optional hint={hints.slug} error={errors.slug}>
          <Input
            id={fid("slug")}
            name="slug"
            defaultValue={retailer?.slug ?? ""}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={120}
            aria-invalid={errors.slug ? true : undefined}
            aria-describedby={describedBy(fid("slug"), { hint: hints.slug, error: errors.slug })}
          />
        </Field>
      </div>

      <Field id={fid("country")} label="Country" hint={hints.country} error={errors.countryCode}>
        {countryLocked ? <input type="hidden" name="countryCode" value={retailer.country.code} /> : null}
        <NativeSelect
          id={fid("country")}
          name={countryLocked ? undefined : "countryCode"}
          defaultValue={retailer?.country.code ?? countries.find((country) => country.enabled)?.code ?? ""}
          disabled={countryLocked}
          required
          className="w-full sm:max-w-xs"
          aria-invalid={errors.countryCode ? true : undefined}
          aria-describedby={describedBy(fid("country"), { hint: hints.country, error: errors.countryCode })}
        >
          {countries.map((country) => (
            <NativeSelectOption key={country.code} value={country.code}>
              {country.name}
              {country.enabled ? "" : " (not launched yet)"}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("website")} label="Website" optional error={errors.websiteUrl}>
          <Input
            id={fid("website")}
            name="websiteUrl"
            type="url"
            placeholder="https://"
            defaultValue={retailer?.websiteUrl ?? ""}
            aria-invalid={errors.websiteUrl ? true : undefined}
            aria-describedby={describedBy(fid("website"), { error: errors.websiteUrl })}
          />
        </Field>
        <Field id={fid("flyer")} label="Official weekly flyer page" optional error={errors.officialFlyerUrl}>
          <Input
            id={fid("flyer")}
            name="officialFlyerUrl"
            type="url"
            placeholder="https://"
            defaultValue={retailer?.officialFlyerUrl ?? ""}
            aria-invalid={errors.officialFlyerUrl ? true : undefined}
            aria-describedby={describedBy(fid("flyer"), { error: errors.officialFlyerUrl })}
          />
        </Field>
      </div>

      <Field id={fid("description")} label="Description" optional error={errors.description}>
        <Textarea
          id={fid("description")}
          name="description"
          maxLength={1000}
          rows={3}
          defaultValue={retailer?.description ?? ""}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={describedBy(fid("description"), { error: errors.description })}
        />
      </Field>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 text-sm font-semibold">Data integration</legend>
        <Field id={fid("integration")} label="Integration status" hint={hints.integration} error={errors.integrationStatus}>
          {systemStatus ? (
            <p id={fid("integration")} className="text-sm">
              {INTEGRATION_STATUS_LABELS[systemStatus]} <span className="text-muted-foreground">(set by the system)</span>
            </p>
          ) : (
            <NativeSelect
              id={fid("integration")}
              name="integrationStatus"
              defaultValue={retailer?.integrationStatus ?? "not_started"}
              className="w-full sm:max-w-xs"
              aria-invalid={errors.integrationStatus ? true : undefined}
              aria-describedby={describedBy(fid("integration"), { hint: hints.integration, error: errors.integrationStatus })}
            >
              {ADMIN_SETTABLE_INTEGRATION_STATUSES.map((status) => (
                <NativeSelectOption key={status} value={status}>
                  {INTEGRATION_STATUS_LABELS[status]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field id={fid("integration-notes")} label="Integration notes" optional error={errors.integrationNotes}>
          <Textarea
            id={fid("integration-notes")}
            name="integrationNotes"
            maxLength={2000}
            rows={3}
            placeholder="Who was contacted, terms reviewed, next steps…"
            defaultValue={retailer?.integrationNotes ?? ""}
            aria-invalid={errors.integrationNotes ? true : undefined}
            aria-describedby={describedBy(fid("integration-notes"), { error: errors.integrationNotes })}
          />
        </Field>
        <p className="text-xs text-muted-foreground">
          Data sources and their permission records are managed under Sources. Without an approved source, offers are entered by staff.
        </p>
      </fieldset>

      <CheckboxField
        id={fid("enabled")}
        name="enabled"
        label="Show on the website"
        hint={hints.enabled}
        defaultChecked={retailer?.enabled ?? false}
        disabled={retailer?.archived}
      />

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Create retailer"}
        </Button>
      </div>
    </form>
  );
}
