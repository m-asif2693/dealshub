"use client";

import { TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { MatchCandidateList } from "@/components/admin/match-candidates";
import { useFormAction } from "@/components/admin/use-form-action";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatAttributes } from "@/features/admin/catalogue-form";
import { createProductAction, updateProductAction } from "@/features/admin/product-actions";
import { slugify } from "@/lib/slug";
import type { AdminCategoryNode, AdminProduct } from "@/types/admin";
import { SOLD_BY_LABELS, type SoldBy } from "@/types/catalogue";

interface ProductFormProps {
  product?: AdminProduct;
  categories: AdminCategoryNode[];
  countries: { code: string; name: string; enabled: boolean }[];
  /** Brand spellings already in use (suggestions). */
  brands: string[];
  defaultCategoryId?: string;
}

/** The URL name the API will generate (mirrors productSlugBase in the API). */
function previewSlug(brand: string, name: string, size: string): string {
  const startsWithBrand = brand && name.toLowerCase().startsWith(brand.toLowerCase());
  const title = brand && !startsWithBrand ? `${brand} ${name}` : name;
  return slugify(`${title} ${size}`.replace(/%/g, " percent ").replace(/×/g, " x "));
}

function a11y(id: string, error: string | undefined, hint?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(id, { hint, error }) };
}

/**
 * Create or edit a catalogue product. The API parses the size, checks barcodes (check digits,
 * in-store codes, uniqueness) and stops probable duplicates until the admin confirms them.
 */
export function ProductForm({ product, categories, countries, brands, defaultCategoryId }: ProductFormProps) {
  const fid = useFieldIds("product");
  const editing = !!product;
  const { state, formAction, pending, onSubmit } = useFormAction(editing ? updateProductAction : createProductAction);
  const errors = state.fieldErrors ?? {};
  const [name, setName] = useState(product?.name ?? "");
  const [brand, setBrand] = useState(product?.brand ?? "");
  const [size, setSize] = useState(product?.size?.display ?? "");
  const [soldBy, setSoldBy] = useState<SoldBy>(product?.soldBy ?? "package");
  const initialCategory = product ? (product.subcategory?.id ?? product.category.id) : (defaultCategoryId ?? "");
  const defaultCountries = product?.countryCodes ?? countries.filter((country) => country.enabled).map((country) => country.code);

  const hints = {
    name: "The product's own name, without the brand or size, e.g. “2% Milk”.",
    brand: "Leave empty for unbranded products such as loose produce.",
    slug: editing ? "Changing it changes the product's public link." : `Leave empty to use “${previewSlug(brand, name, soldBy === "package" ? size : "") || "generated-from-the-name"}”.`,
    category: "Choose the most specific category.",
    size: "As printed on the package: “2 L”, “750 g”, “6 x 355 mL”, “12 ct”. Converted to grams or millilitres for comparisons.",
    barcodes: "UPC or EAN numbers, one per line. Check digits are verified; in-store codes are refused.",
    countries: "Where this exact product is sold.",
    attributes: "Optional details that tell variants apart, one per line, e.g. “fat: 2%”.",
    enabled: product?.archived ? "Restore the product before showing it again." : "Disabled products are hidden from the website.",
  };

  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-6">
      {product ? <input type="hidden" name="productId" value={product.id} /> : null}
      <FormMessage state={state} />

      {state.duplicates && state.duplicates.length > 0 ? (
        <section aria-labelledby="duplicates-heading" className="grid gap-3 rounded-xl border border-amber-500/40 bg-amber-50 p-4 dark:bg-amber-950/20">
          <h2 id="duplicates-heading" className="flex items-center gap-2 font-semibold">
            <TriangleAlertIcon className="size-4" aria-hidden /> Possible duplicates
          </h2>
          <p className="text-sm text-muted-foreground">
            A product should exist only once so that every retailer&apos;s offers point to it. Open the products below to
            compare. If one of them is the same product, don&apos;t create a new one. If they are different, tick each one and
            save again.
          </p>
          <MatchCandidateList candidates={state.duplicates} selectable />
        </section>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("name")} label="Name" hint={hints.name} error={errors.name}>
          <Input
            id={fid("name")}
            name="name"
            required
            minLength={2}
            maxLength={160}
            value={name}
            onChange={(event) => setName(event.target.value)}
            {...a11y(fid("name"), errors.name, hints.name)}
          />
        </Field>
        <Field id={fid("brand")} label="Brand" optional hint={hints.brand} error={errors.brand}>
          <Input
            id={fid("brand")}
            name="brand"
            maxLength={80}
            list={fid("brand-options")}
            autoComplete="off"
            value={brand}
            onChange={(event) => setBrand(event.target.value)}
            {...a11y(fid("brand"), errors.brand, hints.brand)}
          />
          <datalist id={fid("brand-options")}>
            {brands.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("category")} label="Category" hint={hints.category} error={errors.categoryId}>
          <NativeSelect id={fid("category")} name="categoryId" required defaultValue={initialCategory} className="w-full" {...a11y(fid("category"), errors.categoryId, hints.category)}>
            <NativeSelectOption value="" disabled>
              Choose a category
            </NativeSelectOption>
            {categories.map((top) => (
              <NativeSelectOptGroup key={top.id} label={top.name}>
                <NativeSelectOption value={top.id}>
                  {top.name}
                  {top.children.length > 0 ? " (no subcategory)" : ""}
                  {top.enabled ? "" : " (hidden)"}
                </NativeSelectOption>
                {top.children.map((child) => (
                  <NativeSelectOption key={child.id} value={child.id}>
                    {top.name} › {child.name}
                    {child.effectiveEnabled ? "" : " (hidden)"}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            ))}
          </NativeSelect>
        </Field>
        <Field id={fid("slug")} label="URL name" optional hint={hints.slug} error={errors.slug}>
          <Input
            id={fid("slug")}
            name="slug"
            defaultValue={product?.slug ?? ""}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={120}
            {...a11y(fid("slug"), errors.slug, hints.slug)}
          />
        </Field>
      </div>

      <fieldset className="grid gap-4 rounded-xl border p-4">
        <legend className="px-1 text-sm font-semibold">Size</legend>
        <div className="grid gap-2" role="radiogroup" aria-label="How is it sold?">
          {(Object.keys(SOLD_BY_LABELS) as SoldBy[]).map((option) => (
            <label key={option} className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="soldBy"
                value={option}
                checked={soldBy === option}
                onChange={() => setSoldBy(option)}
                className="size-4 accent-primary"
              />
              {SOLD_BY_LABELS[option]}
            </label>
          ))}
        </div>
        {soldBy === "package" ? (
          <Field id={fid("size")} label="Package size" hint={hints.size} error={errors.size}>
            <Input
              id={fid("size")}
              name="size"
              required
              maxLength={40}
              value={size}
              onChange={(event) => setSize(event.target.value)}
              className="sm:max-w-xs"
              {...a11y(fid("size"), errors.size, hints.size)}
            />
          </Field>
        ) : (
          <p className="text-sm text-muted-foreground">
            {soldBy === "weight" ? "Prices for this product will be per kilogram or pound." : "Prices for this product will be per piece."}
            {errors.size ? <span className="block font-medium text-destructive">{errors.size}</span> : null}
          </p>
        )}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("barcodes")} label="Barcodes" optional hint={hints.barcodes} error={errors.barcodes}>
          <Textarea
            id={fid("barcodes")}
            name="barcodes"
            rows={3}
            defaultValue={product?.barcodes.map((barcode) => barcode.code).join("\n") ?? ""}
            className="font-mono"
            {...a11y(fid("barcodes"), errors.barcodes, hints.barcodes)}
          />
        </Field>
        <Field id={fid("attributes")} label="Attributes" optional hint={hints.attributes} error={errors.attributes}>
          <Textarea
            id={fid("attributes")}
            name="attributes"
            rows={3}
            defaultValue={product ? formatAttributes(product.attributes) : ""}
            placeholder="fat: 2%"
            {...a11y(fid("attributes"), errors.attributes, hints.attributes)}
          />
        </Field>
      </div>

      <fieldset className="grid gap-2" aria-describedby={fid("countries-hint")}>
        <legend className="text-sm font-medium">Sold in</legend>
        <div className="flex flex-wrap gap-4">
          {countries.map((country) => (
            <label key={country.code} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="countryCodes"
                value={country.code}
                defaultChecked={defaultCountries.includes(country.code)}
                className="size-4 accent-primary"
              />
              {country.name}
              {country.enabled ? "" : " (not launched yet)"}
            </label>
          ))}
        </div>
        <p id={fid("countries-hint")} className="text-xs text-muted-foreground">
          {hints.countries}
        </p>
        {errors.countryCodes ? <p className="text-xs font-medium text-destructive">{errors.countryCodes}</p> : null}
      </fieldset>

      <Field id={fid("description")} label="Description" optional error={errors.description}>
        <Textarea
          id={fid("description")}
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={product?.description ?? ""}
          {...a11y(fid("description"), errors.description)}
        />
      </Field>

      <CheckboxField
        id={fid("enabled")}
        name="enabled"
        label="Show on the website"
        hint={hints.enabled}
        defaultChecked={product?.enabled ?? false}
        disabled={product?.archived}
      />

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Create product"}
        </Button>
      </div>
    </form>
  );
}
