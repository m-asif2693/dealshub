import { describedBy } from "@/components/admin/field";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import type { LocationTreeCountry } from "@/types/location";

/** Value of a city choice: "ca/ontario/toronto". */
export function cityChoiceValue(country: string, region: string, city: string): string {
  return `${country}/${region}/${city}`;
}

/** One select with every available city, grouped by country (few cities, best on phones). */
export function CityChoice({
  id,
  name = "cityChoice",
  tree,
  defaultValue,
  error,
  hint,
  allowNone,
}: {
  id: string;
  name?: string;
  tree: LocationTreeCountry[];
  defaultValue?: string | undefined;
  error?: string | undefined;
  hint?: string | undefined;
  allowNone?: string | undefined;
}) {
  return (
    <NativeSelect
      id={id}
      name={name}
      defaultValue={defaultValue ?? ""}
      className="w-full"
      aria-invalid={error ? true : undefined}
      aria-describedby={describedBy(id, { hint, error })}
    >
      <NativeSelectOption value="">{allowNone ?? "Choose your city"}</NativeSelectOption>
      {tree.map((country) => (
        <NativeSelectOptGroup key={country.slug} label={country.name}>
          {country.regions.flatMap((region) =>
            region.cities.map((city) => (
              <NativeSelectOption key={`${region.slug}/${city.slug}`} value={cityChoiceValue(country.slug, region.slug, city.slug)}>
                {city.name}, {region.name}
              </NativeSelectOption>
            )),
          )}
        </NativeSelectOptGroup>
      ))}
    </NativeSelect>
  );
}
