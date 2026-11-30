"use client";

import { useState } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Input } from "@/components/ui/input";
import { DAY_LABELS, DAYS_OF_WEEK, type DayOfWeek, type OpeningPeriod } from "@/types/store";

/** Time inputs cannot show "24:00"; midnight at the end of the day is entered as 00:00. */
function toInputTime(time: string | undefined): string {
  return time === "24:00" ? "00:00" : (time ?? "");
}

interface OpeningHoursFieldsProps {
  periods: OpeningPeriod[];
  verified: boolean;
  error?: string | undefined;
}

/**
 * One opening period per day (the API supports more; split hours are rare for grocery stores).
 * Leaving every day empty means "hours unknown". Hours appear publicly only when verified.
 */
export function OpeningHoursFields({ periods, verified, error }: OpeningHoursFieldsProps) {
  const fid = useFieldIds("hours");
  const byDay = new Map(periods.map((period) => [period.day, period]));
  const hasAnyHours = periods.length > 0;
  const [closed, setClosed] = useState<Record<DayOfWeek, boolean>>(
    () => Object.fromEntries(DAYS_OF_WEEK.map((day) => [day, hasAnyHours && !byDay.has(day)])) as Record<DayOfWeek, boolean>,
  );

  return (
    <fieldset className="grid gap-4 rounded-xl border p-4" aria-describedby={error ? fid("error") : fid("hint")}>
      <legend className="px-1 text-sm font-semibold">Opening hours</legend>
      <p id={fid("hint")} className="text-xs text-muted-foreground">
        Store-local times. A closing time earlier than the opening time runs past midnight. For a store open 24 hours enter
        00:00 – 00:00. Leave every day empty if the hours are unknown.
      </p>
      <div className="grid gap-2">
        {DAYS_OF_WEEK.map((day) => {
          const period = byDay.get(day);
          const isClosed = closed[day];
          return (
            <div key={day} className="grid grid-cols-[6.5rem_1fr] items-center gap-x-3 gap-y-2 sm:grid-cols-[7rem_auto_1fr]">
              <span className="text-sm font-medium" id={fid(`${day}-label`)}>
                {DAY_LABELS[day]}
              </span>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  name={`hours.${day}.closed`}
                  checked={isClosed}
                  onChange={(event) => setClosed((current) => ({ ...current, [day]: event.target.checked }))}
                  className="size-4 accent-primary"
                  aria-describedby={fid(`${day}-label`)}
                />
                Closed
              </label>
              <div className="col-span-2 flex items-center gap-2 sm:col-span-1">
                <Input
                  type="time"
                  name={`hours.${day}.opens`}
                  aria-label={`${DAY_LABELS[day]} opens`}
                  defaultValue={toInputTime(period?.opens)}
                  disabled={isClosed}
                  className="w-32"
                />
                <span aria-hidden>–</span>
                <Input
                  type="time"
                  name={`hours.${day}.closes`}
                  aria-label={`${DAY_LABELS[day]} closes`}
                  defaultValue={toInputTime(period?.closes)}
                  disabled={isClosed}
                  className="w-32"
                />
              </div>
            </div>
          );
        })}
      </div>
      {error ? (
        <p id={fid("error")} className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <CheckboxField
        id={fid("verified")}
        name="hoursVerified"
        label="I verified these hours with the store or the retailer's website"
        hint="Unverified hours are saved but never shown on the website."
        defaultChecked={verified}
      />
    </fieldset>
  );
}
