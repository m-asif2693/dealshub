/** Mirrors the public store/retailer DTOs (backend/src/modules/stores|retailers/*.dto.ts). */
import type { CurrencyCode } from "./location";

export type DayOfWeek = "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday" | "sunday";

export const DAYS_OF_WEEK: readonly DayOfWeek[] = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

export const DAY_LABELS: Record<DayOfWeek, string> = {
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
};

export interface OpeningPeriod {
  day: DayOfWeek;
  opens: string;
  closes: string;
}

export interface Store {
  id: string;
  slug: string;
  name: string;
  path: string;
  retailer: {
    id: string;
    slug: string;
    name: string;
    logoUrl: string | null;
    websiteUrl: string | null;
    officialFlyerUrl: string | null;
  };
  address: {
    line1: string;
    line2: string | null;
    postalCode: string;
    city: string;
    regionCode: string;
    countryCode: string;
    formatted: string;
  };
  coordinates: { latitude: number; longitude: number } | null;
  timezone: string;
  /** Present only when the hours were verified. */
  hours: { periods: OpeningPeriod[]; verifiedAt: string } | null;
  phone: { e164: string; display: string } | null;
  websiteUrl: string | null;
}

export interface Retailer {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  websiteUrl: string | null;
  officialFlyerUrl: string | null;
  countryCode: string;
  currencyCode: CurrencyCode;
  logoUrl: string | null;
}

export interface RetailerWithStoreCount extends Retailer {
  storeCount: number;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface Paginated<T> {
  items: T[];
  meta: PaginationMeta;
}
