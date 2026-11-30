"use client";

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
import { createSourceAction, updateSourceAction } from "@/features/admin/source-actions";
import { presetOf, SCHEDULE_PRESETS, SCHEDULE_TIME_ZONES } from "@/features/admin/source-form";
import { type AdminSource, type CollectionMethod, type SourceOptions, TRUSTED_FEED_METHODS } from "@/types/sources";

function a11y(id: string, error: string | undefined, hint?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(id, { hint, error }) };
}

/**
 * Records a data source and how it is collected (spec 7.1, 21.8). A new source starts disabled,
 * with its permission waiting for a super admin's decision.
 */
export function SourceForm({
  source,
  retailers,
  options,
  canApprove,
  defaultRetailerId,
}: {
  source?: AdminSource;
  retailers: { id: string; name: string; countryCode: string }[];
  options: SourceOptions;
  /** Super admins decide whether a source may publish without review. */
  canApprove: boolean;
  defaultRetailerId?: string;
}) {
  const fid = useFieldIds("source");
  const editing = !!source;
  const { state, formAction, pending, onSubmit } = useFormAction(editing ? updateSourceAction : createSourceAction);
  const errors = state.fieldErrors ?? {};
  const [method, setMethod] = useState<CollectionMethod>(source?.collectionMethod ?? "authorized_feed");
  const [preset, setPreset] = useState(presetOf(source?.schedule?.cron));
  const adapters = options.adapters.filter((adapter) => adapter.methods.includes(method));

  const hints = {
    method: "Official APIs, authorised feeds and partnerships come first. Websites are collected only with written permission and never behind logins or anti-bot measures.",
    adapter: adapters.length === 0 && method !== "manual" ? "No collector exists for this method yet: the source can be recorded and reviewed, but not run." : "The program that reads this source.",
    endpoint: "The address of the feed or API the collector reads.",
    rate: "Requests per minute to the source. Agreed with the source, or kept low (6 by default).",
    stale: "Collected offers not seen again within this many hours stop showing as current.",
    publish: "Offers that pass every check and match a product exactly go live without a person's review. Large discounts are always reviewed.",
  };

  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-6">
      {source ? <input type="hidden" name="sourceId" value={source.id} /> : null}
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("name")} label="Name" error={errors.name}>
          <Input id={fid("name")} name="name" required maxLength={120} defaultValue={source?.name ?? ""} placeholder="Weekly offers feed" {...a11y(fid("name"), errors.name)} />
        </Field>
        {editing ? (
          <Field id={fid("retailer")} label="Retailer">
            <Input id={fid("retailer")} value={source.retailer?.name ?? "Unknown retailer"} readOnly disabled />
          </Field>
        ) : (
          <Field id={fid("retailer")} label="Retailer" error={errors.retailerId}>
            <NativeSelect id={fid("retailer")} name="retailerId" defaultValue={defaultRetailerId ?? ""} required className="w-full" {...a11y(fid("retailer"), errors.retailerId)}>
              <NativeSelectOption value="">Choose a retailer</NativeSelectOption>
              {retailers.map((retailer) => (
                <NativeSelectOption key={retailer.id} value={retailer.id}>
                  {retailer.name} ({retailer.countryCode})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        )}
      </div>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 font-semibold">How the data is obtained</legend>
        <Field id={fid("method")} label="Collection method" hint={hints.method} error={errors.collectionMethod}>
          <NativeSelect
            id={fid("method")}
            name="collectionMethod"
            value={method}
            onChange={(event) => setMethod(event.target.value as CollectionMethod)}
            className="w-full"
            {...a11y(fid("method"), errors.collectionMethod, hints.method)}
          >
            {options.collectionMethods.map((option) => (
              <NativeSelectOption key={option.value} value={option.value}>
                {option.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        {method !== "manual" ? (
          <>
            <Field id={fid("adapter")} label="Collector" hint={hints.adapter} error={errors.adapterKey}>
              <NativeSelect id={fid("adapter")} name="adapterKey" defaultValue={source?.adapterKey ?? adapters[0]?.key ?? ""} key={method} className="w-full" {...a11y(fid("adapter"), errors.adapterKey, hints.adapter)}>
                <NativeSelectOption value="">None yet</NativeSelectOption>
                {adapters.map((adapter) => (
                  <NativeSelectOption key={adapter.key} value={adapter.key}>
                    {adapter.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field id={fid("endpoint")} label="Feed or API address" hint={hints.endpoint} error={errors.endpointUrl}>
              <Input id={fid("endpoint")} name="endpointUrl" type="url" inputMode="url" placeholder="https://" defaultValue={source?.endpointUrl ?? ""} {...a11y(fid("endpoint"), errors.endpointUrl, hints.endpoint)} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id={fid("rate")} label="Requests per minute" hint={hints.rate} error={errors.requestsPerMinute}>
                <Input id={fid("rate")} name="requestsPerMinute" type="number" min={1} max={120} defaultValue={source?.requestsPerMinute ?? 6} {...a11y(fid("rate"), errors.requestsPerMinute, hints.rate)} />
              </Field>
              <Field id={fid("stale")} label="Offers stay current for (hours)" hint={hints.stale} error={errors.staleAfterHours}>
                <Input id={fid("stale")} name="staleAfterHours" type="number" min={1} max={720} defaultValue={source?.staleAfterHours ?? 48} {...a11y(fid("stale"), errors.staleAfterHours, hints.stale)} />
              </Field>
            </div>
          </>
        ) : (
          <input type="hidden" name="adapterKey" value="" />
        )}
      </fieldset>

      {method !== "manual" ? (
        <fieldset className="grid gap-4 rounded-xl border p-4">
          <legend className="px-1 font-semibold">Schedule</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={fid("preset")} label="Collect" error={undefined}>
              <NativeSelect id={fid("preset")} name="schedulePreset" value={preset} onChange={(event) => setPreset(event.target.value)} className="w-full">
                <NativeSelectOption value="">Only when started by staff</NativeSelectOption>
                {Object.entries(SCHEDULE_PRESETS).map(([key, value]) => (
                  <NativeSelectOption key={key} value={key}>
                    {value.label}
                  </NativeSelectOption>
                ))}
                <NativeSelectOption value="custom">Custom (cron pattern)</NativeSelectOption>
              </NativeSelect>
            </Field>
            {preset ? (
              <Field id={fid("timezone")} label="Time zone" error={errors.scheduleTimezone}>
                <NativeSelect id={fid("timezone")} name="scheduleTimezone" defaultValue={source?.schedule?.timezone ?? "America/Toronto"} className="w-full" {...a11y(fid("timezone"), errors.scheduleTimezone)}>
                  {SCHEDULE_TIME_ZONES.map((zone) => (
                    <NativeSelectOption key={zone} value={zone}>
                      {zone.replace("_", " ")}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
          </div>
          {preset === "custom" ? (
            <Field id={fid("cron")} label="Cron pattern" hint="minute hour day-of-month month day-of-week, e.g. “30 5 * * 2” (Tuesdays at 5:30)" error={errors.scheduleCron}>
              <Input id={fid("cron")} name="scheduleCron" defaultValue={source?.schedule?.cron ?? ""} className="font-mono" {...a11y(fid("cron"), errors.scheduleCron, "x")} />
            </Field>
          ) : null}
        </fieldset>
      ) : null}

      <Field id={fid("notes")} label="Notes" optional error={errors.notes}>
        <Textarea id={fid("notes")} name="notes" rows={2} maxLength={1000} defaultValue={source?.notes ?? ""} {...a11y(fid("notes"), errors.notes)} />
      </Field>

      {canApprove && TRUSTED_FEED_METHODS.includes(method) ? (
        <div>
          <input type="hidden" name="publishWithoutReviewShown" value="1" />
          <CheckboxField
            id={fid("publish")}
            name="publishWithoutReview"
            defaultChecked={source?.publishWithoutReview ?? false}
            label="Publish offers from this source without a person's review"
            hint={hints.publish}
          />
        </div>
      ) : null}

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Save source"}
        </Button>
      </div>
    </form>
  );
}
