import { SlidersHorizontalIcon, XIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { CleanQueryForm } from "@/components/deals/clean-query-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import {
  activeFilterKeys,
  DEFAULT_DEAL_SORT,
  type DealFilterKey,
  type DealFilters,
  dealsHref,
  DISCOUNT_CHOICES,
  EXPIRY_CHOICES,
  withoutFilter,
} from "@/features/deals/deal-query";
import { formatMoney } from "@/lib/format";
import { DEAL_SORTS, type DealFacets, PROMOTION_LABELS, type PromotionType } from "@/types/deals";
import type { CurrencyCode } from "@/types/location";

/** A labelled control; the label wraps it, so no ids are needed (pages stay mounted while hidden). */
function Control({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm font-medium">
      <span>{label}</span>
      {children}
    </label>
  );
}

const selectClass = "w-full";

/** A value no longer among the choices (e.g. a retailer whose deals ended) stays selectable. */
function missing(value: string | undefined, values: string[]): string | null {
  return value !== undefined && !values.includes(value) ? value : null;
}

/** Human-readable label of an active filter, for the removable chips. */
export function filterLabel(key: DealFilterKey, value: string, facets: DealFacets, currencyCode: CurrencyCode): string {
  switch (key) {
    case "q":
      return `“${value}”`;
    case "category": {
      for (const category of facets.categories) {
        if (category.slug === value) return category.name;
        const sub = category.subcategories.find((subcategory) => subcategory.slug === value);
        if (sub) return sub.name;
      }
      return value;
    }
    case "retailer":
      return facets.retailers.find((retailer) => retailer.slug === value)?.name ?? value;
    case "store":
      return facets.stores.find((store) => store.slug === value)?.name ?? value;
    case "brand":
      return value;
    case "dealType":
      return PROMOTION_LABELS[value as PromotionType] ?? value;
    case "minDiscount":
      return `${value}% off or more`;
    case "maxPrice":
      return `Up to ${formatMoney(Math.round(Number(value) * 100), currencyCode)}`;
    case "expiresWithin":
      return `Ends within ${EXPIRY_CHOICES.find((choice) => choice.value === value)?.label ?? `${value} days`}`;
    case "timing":
      return "Upcoming offers";
    case "sort":
      return DEAL_SORTS.find((sort) => sort.value === value)?.label ?? value;
  }
}

/**
 * Filters and sorting for a city's deals (spec 10.2–10.3) as a plain GET form: it works without
 * JavaScript, and every filtered view has its own shareable URL.
 */
export function DealFiltersForm({
  action,
  facets,
  filters,
  currencyCode,
}: {
  action: string;
  facets: DealFacets;
  filters: DealFilters;
  currencyCode: CurrencyCode;
}) {
  const active = activeFilterKeys(filters);
  const chips = [...(filters.q ? (["q"] as const) : []), ...active];
  const categoryValues = facets.categories.flatMap((category) => [category.slug, ...category.subcategories.map((sub) => sub.slug)]);
  const extraCategory = missing(filters.category, categoryValues);
  const extraRetailer = missing(
    filters.retailer,
    facets.retailers.map((retailer) => retailer.slug),
  );
  const extraStore = missing(
    filters.store,
    facets.stores.map((store) => store.slug),
  );
  const extraBrand = missing(
    filters.brand,
    facets.brands.map((brand) => brand.brand),
  );

  return (
    <div className="grid gap-3">
      <CleanQueryForm action={action} defaults={{ sort: DEFAULT_DEAL_SORT, timing: "current" }} className="grid gap-4 rounded-xl border bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_13rem_auto] sm:items-end">
          <Control label="Search deals">
            <Input name="q" type="search" maxLength={100} defaultValue={filters.q} placeholder="Milk, eggs, a brand…" />
          </Control>
          <Control label="Sort by">
            <NativeSelect name="sort" defaultValue={filters.sort ?? DEFAULT_DEAL_SORT} className={selectClass}>
              {DEAL_SORTS.map((sort) => (
                <NativeSelectOption key={sort.value} value={sort.value}>
                  {sort.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Control>
          <Button type="submit">Apply</Button>
        </div>

        <details open={active.length > 0} className="group">
          <summary className="flex w-fit cursor-pointer items-center gap-2 rounded text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            <SlidersHorizontalIcon className="size-4" aria-hidden />
            More filters{active.length > 0 ? ` (${active.length} active)` : ""}
          </summary>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Control label="Category">
              <NativeSelect name="category" defaultValue={filters.category ?? ""} className={selectClass}>
                <NativeSelectOption value="">All categories</NativeSelectOption>
                {extraCategory ? <NativeSelectOption value={extraCategory}>{extraCategory}</NativeSelectOption> : null}
                {facets.categories.map((category) => (
                  <NativeSelectOptGroup key={category.slug} label={category.name}>
                    <NativeSelectOption value={category.slug}>
                      All {category.name} ({category.count})
                    </NativeSelectOption>
                    {category.subcategories.map((sub) => (
                      <NativeSelectOption key={sub.slug} value={sub.slug}>
                        {sub.name} ({sub.count})
                      </NativeSelectOption>
                    ))}
                  </NativeSelectOptGroup>
                ))}
              </NativeSelect>
            </Control>
            <Control label="Retailer">
              <NativeSelect name="retailer" defaultValue={filters.retailer ?? ""} className={selectClass}>
                <NativeSelectOption value="">All retailers</NativeSelectOption>
                {extraRetailer ? <NativeSelectOption value={extraRetailer}>{extraRetailer}</NativeSelectOption> : null}
                {facets.retailers.map((retailer) => (
                  <NativeSelectOption key={retailer.slug} value={retailer.slug}>
                    {retailer.name} ({retailer.count})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Control>
            <Control label="Store">
              <NativeSelect name="store" defaultValue={filters.store ?? ""} className={selectClass}>
                <NativeSelectOption value="">All stores</NativeSelectOption>
                {extraStore ? <NativeSelectOption value={extraStore}>{extraStore}</NativeSelectOption> : null}
                {facets.stores.map((store) => (
                  <NativeSelectOption key={store.slug} value={store.slug}>
                    {store.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Control>
            <Control label="Brand">
              <NativeSelect name="brand" defaultValue={filters.brand ?? ""} className={selectClass}>
                <NativeSelectOption value="">All brands</NativeSelectOption>
                {extraBrand ? <NativeSelectOption value={extraBrand}>{extraBrand}</NativeSelectOption> : null}
                {facets.brands.map((brand) => (
                  <NativeSelectOption key={brand.key} value={brand.brand}>
                    {brand.brand} ({brand.count})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Control>
            <Control label="Type of offer">
              <NativeSelect name="dealType" defaultValue={filters.dealType ?? ""} className={selectClass}>
                <NativeSelectOption value="">All offers</NativeSelectOption>
                {Object.entries(PROMOTION_LABELS).map(([value, label]) => (
                  <NativeSelectOption key={value} value={value}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Control>
            <Control label="Discount">
              <NativeSelect name="minDiscount" defaultValue={filters.minDiscount ?? ""} className={selectClass}>
                <NativeSelectOption value="">Any discount</NativeSelectOption>
                {filters.minDiscount && !DISCOUNT_CHOICES.map(String).includes(filters.minDiscount) ? (
                  <NativeSelectOption value={filters.minDiscount}>{filters.minDiscount}% off or more</NativeSelectOption>
                ) : null}
                {DISCOUNT_CHOICES.map((percent) => (
                  <NativeSelectOption key={percent} value={String(percent)}>
                    {percent}% off or more
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Control>
            <Control label={`Maximum price (${currencyCode})`}>
              <Input name="maxPrice" type="number" inputMode="decimal" min="0.01" max="10000" step="0.01" defaultValue={filters.maxPrice} placeholder="5.00" />
            </Control>
            <Control label="Ends within">
              <NativeSelect name="expiresWithin" defaultValue={filters.expiresWithin ?? ""} className={selectClass}>
                <NativeSelectOption value="">Any time</NativeSelectOption>
                {EXPIRY_CHOICES.map((choice) => (
                  <NativeSelectOption key={choice.value} value={choice.value}>
                    {choice.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Control>
            <Control label="Show">
              <NativeSelect name="timing" defaultValue={filters.timing ?? "current"} className={selectClass}>
                <NativeSelectOption value="current">Offers running now</NativeSelectOption>
                <NativeSelectOption value="upcoming">Upcoming offers</NativeSelectOption>
              </NativeSelect>
            </Control>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="submit">Apply filters</Button>
            {chips.length > 0 || filters.sort ? (
              <Button asChild variant="ghost">
                <Link href={action}>Clear all</Link>
              </Button>
            ) : null}
          </div>
        </details>
      </CleanQueryForm>

      {chips.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Active filters">
          {chips.map((key) => (
            <li key={key}>
              <Link
                href={dealsHref(action, withoutFilter(filters, key))}
                className="inline-flex items-center gap-1 rounded-full border bg-secondary px-3 py-1 text-sm text-secondary-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {filterLabel(key, filters[key]!, facets, currencyCode)}
                <XIcon className="size-3.5" aria-hidden />
                <span className="sr-only">(remove this filter)</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
