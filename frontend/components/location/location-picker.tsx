"use client";

import { Loader2Icon, MapPinIcon } from "lucide-react";
import { type ChangeEvent, useActionState, useId, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { saveLocationAction, type SaveLocationState } from "@/features/location/actions";
import { validatePostalCode } from "@/features/location/postal-code";
import { fetchCities, fetchRegions } from "@/services/client/location-client";
import type { City, Country, Region } from "@/types/location";

export interface LocationPickerProps {
  countries: Country[];
  initialCountry?: string;
  initialRegion?: string;
  initialCity?: string;
  initialPostalCode?: string;
  initialRegions?: Region[];
  initialCities?: City[];
  submitLabel?: string;
}

const INITIAL_STATE: SaveLocationState = { status: "idle" };

/**
 * Country -> province/state -> city (+ optional postal code) selection.
 * Lists load on demand as the visitor chooses; a level with a single option is pre-selected.
 * The choice is validated and saved by the `saveLocationAction` Server Action.
 */
export function LocationPicker({
  countries,
  initialCountry = "",
  initialRegion = "",
  initialCity = "",
  initialPostalCode = "",
  initialRegions = [],
  initialCities = [],
  submitLabel = "Show deals",
}: LocationPickerProps) {
  const [state, dispatch, isSaving] = useActionState(saveLocationAction, INITIAL_STATE);

  const [countrySlug, setCountrySlug] = useState(initialCountry);
  const [regionSlug, setRegionSlug] = useState(initialRegion);
  const [citySlug, setCitySlug] = useState(initialCity);
  const [regions, setRegions] = useState<Region[]>(initialRegions);
  const [cities, setCities] = useState<City[]>(initialCities);
  const [postalCode, setPostalCode] = useState(initialPostalCode);
  const [postalCodeError, setPostalCodeError] = useState<string | null>(null);
  const [loading, setLoading] = useState<"regions" | "cities" | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Each list tracks its latest request; responses for an outdated selection are ignored.
  const regionsRequest = useRef(0);
  const citiesRequest = useRef(0);

  const ids = { country: useId(), region: useId(), city: useId(), postal: useId(), postalHelp: useId(), postalError: useId() };
  const country = countries.find((c) => c.slug === countrySlug) ?? null;
  const shownPostalError = postalCodeError ?? state.fieldErrors?.postalCode ?? null;

  async function loadCities(countryValue: string, regionValue: string) {
    const request = ++citiesRequest.current;
    setLoading("cities");
    try {
      const list = await fetchCities(countryValue, regionValue);
      if (request !== citiesRequest.current) return;
      setCities(list);
      if (list.length === 1) setCitySlug(list[0]!.slug);
    } catch {
      if (request === citiesRequest.current) setLoadError("We couldn't load cities. Please try again.");
    } finally {
      if (request === citiesRequest.current) setLoading(null);
    }
  }

  async function handleCountryChange(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value;
    const request = ++regionsRequest.current;
    citiesRequest.current += 1; // cities of the previous country are no longer wanted
    setCountrySlug(value);
    setRegionSlug("");
    setCitySlug("");
    setRegions([]);
    setCities([]);
    setLoading(null);
    setLoadError(null);
    setPostalCodeError(null);
    if (!value) return;

    setLoading("regions");
    let list: Region[];
    try {
      list = await fetchRegions(value);
    } catch {
      if (request === regionsRequest.current) {
        setLoading(null);
        setLoadError("We couldn't load provinces and states. Please try again.");
      }
      return;
    }
    if (request !== regionsRequest.current) return;
    setRegions(list);
    setLoading(null);
    if (list.length === 1) {
      setRegionSlug(list[0]!.slug);
      await loadCities(value, list[0]!.slug);
    }
  }

  async function handleRegionChange(event: ChangeEvent<HTMLSelectElement>) {
    const value = event.target.value;
    setRegionSlug(value);
    setCitySlug("");
    setCities([]);
    setLoadError(null);
    if (value) {
      await loadCities(countrySlug, value);
    } else {
      citiesRequest.current += 1;
      setLoading(null);
    }
  }

  /** Checks the postal code format locally before handing the form to the Server Action. */
  function submit(formData: FormData) {
    const value = String(formData.get("postalCode") ?? "").trim();
    if (value && country) {
      const check = validatePostalCode(country.postalCode.format, value);
      if (!check.valid) {
        setPostalCodeError(check.reason);
        return;
      }
      formData.set("postalCode", check.normalized);
    }
    setPostalCodeError(null);
    dispatch(formData);
  }

  const regionLabel = country?.regionLabel ?? "Province or state";
  const postalLabel = country?.postalCode.label ?? "Postal or ZIP code";

  return (
    <form action={submit} className="grid gap-5" noValidate aria-describedby={state.message ? `${ids.country}-form-error` : undefined}>
      <div className="grid gap-2">
        <Label htmlFor={ids.country}>Country</Label>
        <NativeSelect id={ids.country} name="country" value={countrySlug} onChange={handleCountryChange} required className="w-full">
          <NativeSelectOption value="">Select a country</NativeSelectOption>
          {countries.map((c) => (
            <NativeSelectOption key={c.id} value={c.slug}>
              {c.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="grid gap-2">
        <Label htmlFor={ids.region}>{regionLabel}</Label>
        <NativeSelect
          id={ids.region}
          name="region"
          value={regionSlug}
          onChange={handleRegionChange}
          disabled={!countrySlug || loading === "regions"}
          aria-busy={loading === "regions"}
          required
          className="w-full"
        >
          <NativeSelectOption value="">
            {loading === "regions" ? "Loading…" : `Select a ${regionLabel.toLowerCase()}`}
          </NativeSelectOption>
          {regions.map((r) => (
            <NativeSelectOption key={r.id} value={r.slug}>
              {r.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="grid gap-2">
        <Label htmlFor={ids.city}>City</Label>
        <NativeSelect
          id={ids.city}
          name="city"
          value={citySlug}
          onChange={(event) => setCitySlug(event.target.value)}
          disabled={!regionSlug || loading === "cities"}
          aria-busy={loading === "cities"}
          required
          className="w-full"
        >
          <NativeSelectOption value="">{loading === "cities" ? "Loading…" : "Select a city"}</NativeSelectOption>
          {cities.map((c) => (
            <NativeSelectOption key={c.id} value={c.slug}>
              {c.name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="grid gap-2">
        <Label htmlFor={ids.postal}>
          {postalLabel} <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Input
          id={ids.postal}
          name="postalCode"
          value={postalCode}
          onChange={(event) => {
            setPostalCode(event.target.value);
            setPostalCodeError(null);
          }}
          placeholder={country?.postalCode.example ?? undefined}
          autoComplete="postal-code"
          maxLength={12}
          aria-invalid={shownPostalError ? true : undefined}
          aria-describedby={shownPostalError ? ids.postalError : ids.postalHelp}
        />
        {shownPostalError ? (
          <p id={ids.postalError} className="text-sm text-destructive" role="alert">
            {shownPostalError}
          </p>
        ) : (
          <p id={ids.postalHelp} className="text-sm text-muted-foreground">
            Helps us show the stores closest to you later. We never share it.
          </p>
        )}
      </div>

      <div aria-live="polite" className="contents">
        {loadError ? (
          <Alert variant="destructive">
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        ) : null}
        {state.message ? (
          <Alert variant="destructive" id={`${ids.country}-form-error`}>
            <AlertDescription>{state.message}</AlertDescription>
          </Alert>
        ) : null}
      </div>

      <Button type="submit" size="lg" className="h-11 w-full text-base" disabled={!citySlug || isSaving || loading !== null}>
        {isSaving ? <Loader2Icon className="animate-spin" aria-hidden /> : <MapPinIcon aria-hidden />}
        {isSaving ? "Saving your location…" : submitLabel}
      </Button>
    </form>
  );
}
