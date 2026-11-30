import { DEAL_SORTS, type DealSort, PROMOTION_LABELS, type PromotionType } from "@/types/deals";

/**
 * The deals page's query string: read, validated like the API (invalid values are dropped, never
 * forwarded) and written back for links that keep the other filters.
 */
export const DEAL_FILTER_KEYS = [
  "q",
  "category",
  "retailer",
  "store",
  "brand",
  "dealType",
  "minDiscount",
  "maxPrice",
  "expiresWithin",
  "timing",
  "sort",
] as const;
export type DealFilterKey = (typeof DEAL_FILTER_KEYS)[number];
export type DealFilters = Partial<Record<DealFilterKey, string>>;

export const DEFAULT_DEAL_SORT: DealSort = "discount_desc";
export const DISCOUNT_CHOICES = [10, 25, 50] as const;
export const EXPIRY_CHOICES = [
  { value: "1", label: "24 hours" },
  { value: "3", label: "3 days" },
  { value: "7", label: "7 days" },
] as const;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PRICE = /^\d{1,5}(\.\d{1,2})?$/;

type SearchParams = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function valid(key: DealFilterKey, value: string): boolean {
  switch (key) {
    case "q":
      return value.length <= 100;
    case "category":
    case "retailer":
    case "store":
      return value.length <= 100 && SLUG.test(value);
    case "brand":
      return value.length <= 80;
    case "dealType":
      return Object.hasOwn(PROMOTION_LABELS, value);
    case "minDiscount": {
      const number = Number(value);
      return Number.isInteger(number) && number >= 1 && number <= 99;
    }
    case "maxPrice":
      return PRICE.test(value) && Number(value) > 0 && Number(value) <= 10_000;
    case "expiresWithin":
      return EXPIRY_CHOICES.some((choice) => choice.value === value);
    case "timing":
      return value === "upcoming"; // "current" is the default and never written
    case "sort":
      return value !== DEFAULT_DEAL_SORT && DEAL_SORTS.some((sort) => sort.value === value);
  }
}

export function parseDealQuery(searchParams: SearchParams): { filters: DealFilters; page: number } {
  const filters: DealFilters = {};
  for (const key of DEAL_FILTER_KEYS) {
    const value = first(searchParams[key]);
    if (value !== undefined && valid(key, value)) filters[key] = value;
  }
  const page = Number.parseInt(first(searchParams.page) ?? "1", 10);
  return { filters, page: Number.isInteger(page) && page >= 1 && page <= 1000 ? page : 1 };
}

/** Filters other than the free text and the sort order (what "N active filters" counts). */
export function activeFilterKeys(filters: DealFilters): DealFilterKey[] {
  return DEAL_FILTER_KEYS.filter((key) => key !== "q" && key !== "sort" && filters[key] !== undefined);
}

/** True when the page shows a filtered or re-sorted view (not indexed). */
export function isFilteredView(filters: DealFilters): boolean {
  return DEAL_FILTER_KEYS.some((key) => filters[key] !== undefined);
}

export function dealsHref(basePath: string, filters: DealFilters, page = 1): string {
  const params = new URLSearchParams();
  for (const key of DEAL_FILTER_KEYS) {
    const value = filters[key];
    if (value !== undefined) params.set(key, value);
  }
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export function withoutFilter(filters: DealFilters, key: DealFilterKey): DealFilters {
  const next = { ...filters };
  delete next[key];
  return next;
}

/** Parameters for the API (`/deals`). */
export function toDealListParams(filters: DealFilters, page: number) {
  return {
    ...(filters.q ? { q: filters.q } : {}),
    ...(filters.category ? { category: filters.category } : {}),
    ...(filters.retailer ? { retailer: filters.retailer } : {}),
    ...(filters.store ? { store: filters.store } : {}),
    ...(filters.brand ? { brand: filters.brand } : {}),
    ...(filters.dealType ? { dealType: filters.dealType as PromotionType } : {}),
    ...(filters.minDiscount ? { minDiscount: Number(filters.minDiscount) } : {}),
    ...(filters.maxPrice ? { maxPrice: filters.maxPrice } : {}),
    ...(filters.expiresWithin ? { expiresWithin: filters.expiresWithin } : {}),
    timing: filters.timing === "upcoming" ? ("upcoming" as const) : ("current" as const),
    sort: (filters.sort as DealSort | undefined) ?? DEFAULT_DEAL_SORT,
    page,
  };
}
