import type { CurrencyCode } from '../../utils/money';
import type { PostalCodeFormat } from '../../utils/postal-code';
import type { CountryRecord } from './country.model';

/** Public representation of a country. */
export interface CountryDto {
  id: string;
  code: string;
  slug: string;
  name: string;
  currencyCode: CurrencyCode;
  currencySymbol: string;
  defaultLocale: string;
  defaultTimezone: string;
  dateFormat: string;
  regionLabel: string;
  postalCode: {
    format: PostalCodeFormat;
    label: string;
    example: string | null;
  };
}

export function toCountryDto(country: CountryRecord): CountryDto {
  return {
    id: country._id.toString(),
    code: country.code,
    slug: country.slug,
    name: country.name,
    currencyCode: country.currencyCode,
    currencySymbol: country.currencySymbol,
    defaultLocale: country.defaultLocale,
    defaultTimezone: country.defaultTimezone,
    dateFormat: country.dateFormat,
    regionLabel: country.regionLabel,
    postalCode: {
      format: country.postalCodeFormat,
      label: country.postalCodeLabel,
      example: country.postalCodeExample ?? null,
    },
  };
}
