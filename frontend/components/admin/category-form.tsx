"use client";

import { useState } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFormAction } from "@/components/admin/use-form-action";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { CategoryIcon } from "@/components/catalogue/category-icon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { createCategoryAction, updateCategoryAction } from "@/features/admin/category-actions";
import { slugify } from "@/lib/slug";
import type { AdminCategory } from "@/types/admin";
import { CATEGORY_ICONS, type CategoryIcon as CategoryIconName } from "@/types/catalogue";

export interface ParentOption {
  id: string;
  name: string;
  countryCode: string | null;
}

interface CategoryFormProps {
  category?: AdminCategory;
  /** Top-level categories that can be a parent. */
  parents: ParentOption[];
  countries: { code: string; name: string }[];
  defaultParentId?: string;
}

function iconLabel(icon: string): string {
  return icon.replace(/-/g, " ").replace(/^./, (first) => first.toUpperCase());
}

/** Create or edit a category. The API enforces the two-level tree and country consistency. */
export function CategoryForm({ category, parents, countries, defaultParentId }: CategoryFormProps) {
  const fid = useFieldIds("category");
  const editing = !!category;
  const { state, formAction, pending, onSubmit } = useFormAction(editing ? updateCategoryAction : createCategoryAction);
  const errors = state.fieldErrors ?? {};
  const [name, setName] = useState(category?.name ?? "");
  const [icon, setIcon] = useState<CategoryIconName>(category?.icon ?? "shopping-basket");
  const parentOptions = parents.filter((parent) => parent.id !== category?.id);
  const initialParent = category?.parent?.id ?? (parentOptions.some((parent) => parent.id === defaultParentId) ? defaultParentId : "") ?? "";
  const hasChildren = (category?.childCount ?? 0) > 0;

  const hints = {
    slug: editing ? "Changing it changes the category's public link." : `Used in links. Leave empty to use “${slugify(name) || "generated-from-the-name"}”.`,
    parent: hasChildren
      ? "This category has subcategories, so it stays a top-level category."
      : "Leave empty for a top-level category. Subcategories cannot have their own subcategories.",
    country: "A category limited to one country is hidden everywhere else.",
    enabled: "Disabled categories, their subcategories and their products are hidden from the website.",
  };

  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-6">
      {category ? <input type="hidden" name="categoryId" value={category.id} /> : null}
      <FormMessage state={state} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("name")} label="Name" error={errors.name}>
          <Input
            id={fid("name")}
            name="name"
            required
            minLength={2}
            maxLength={80}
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
            defaultValue={category?.slug ?? ""}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={120}
            aria-invalid={errors.slug ? true : undefined}
            aria-describedby={describedBy(fid("slug"), { hint: hints.slug, error: errors.slug })}
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("parent")} label="Parent category" optional hint={hints.parent} error={errors.parentId}>
          {hasChildren ? <input type="hidden" name="parentId" value="" /> : null}
          <NativeSelect
            id={fid("parent")}
            name={hasChildren ? undefined : "parentId"}
            defaultValue={initialParent}
            disabled={hasChildren}
            className="w-full"
            aria-invalid={errors.parentId ? true : undefined}
            aria-describedby={describedBy(fid("parent"), { hint: hints.parent, error: errors.parentId })}
          >
            <NativeSelectOption value="">None (top-level category)</NativeSelectOption>
            {parentOptions.map((parent) => (
              <NativeSelectOption key={parent.id} value={parent.id}>
                {parent.name}
                {parent.countryCode ? ` (${parent.countryCode} only)` : ""}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field id={fid("country")} label="Available in" hint={hints.country} error={errors.countryCode}>
          <NativeSelect
            id={fid("country")}
            name="countryCode"
            defaultValue={category?.country?.code ?? ""}
            className="w-full"
            aria-invalid={errors.countryCode ? true : undefined}
            aria-describedby={describedBy(fid("country"), { hint: hints.country, error: errors.countryCode })}
          >
            <NativeSelectOption value="">All countries</NativeSelectOption>
            {countries.map((country) => (
              <NativeSelectOption key={country.code} value={country.code}>
                {country.name} only
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>

      <Field id={fid("icon")} label="Icon" hint="Shown on category cards when the category has no image." error={errors.icon}>
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <CategoryIcon icon={icon} className="size-5" />
          </span>
          <NativeSelect
            id={fid("icon")}
            name="icon"
            value={icon}
            onChange={(event) => setIcon(event.target.value as CategoryIconName)}
            className="w-full sm:max-w-xs"
            aria-invalid={errors.icon ? true : undefined}
            aria-describedby={describedBy(fid("icon"), { hint: "icon", error: errors.icon })}
          >
            {CATEGORY_ICONS.map((option) => (
              <NativeSelectOption key={option} value={option}>
                {iconLabel(option)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </Field>

      <Field id={fid("description")} label="Description" optional hint="Shown at the top of the category page." error={errors.description}>
        <Textarea
          id={fid("description")}
          name="description"
          maxLength={500}
          rows={3}
          defaultValue={category?.description ?? ""}
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={describedBy(fid("description"), { hint: "description", error: errors.description })}
        />
      </Field>

      <CheckboxField id={fid("enabled")} name="enabled" label="Show on the website" hint={hints.enabled} defaultChecked={category?.enabled ?? true} />

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Create category"}
        </Button>
      </div>
    </form>
  );
}
