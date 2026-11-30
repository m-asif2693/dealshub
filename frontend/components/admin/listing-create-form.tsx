"use client";

import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from "@/components/ui/native-select";
import { resolveListingAction } from "@/features/admin/source-actions";
import type { AdminCategoryNode } from "@/types/admin";
import type { ListingReview } from "@/types/sources";

/**
 * Creates a catalogue product from a collected listing (admins). The usual duplicate check runs:
 * if the product looks like one already in the catalogue, link the listing to it instead.
 */
export function ListingCreateForm({ review, categories }: { review: ListingReview; categories: AdminCategoryNode[] }) {
  const fid = useFieldIds("listing-product");
  const { state, formAction, pending, onSubmit } = useFormAction(resolveListingAction);
  const errors = state.fieldErrors ?? {};
  const a11y = (id: string, error?: string) => ({ "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(id, { error }) });
  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-4">
      <input type="hidden" name="reviewId" value={review.id} />
      <input type="hidden" name="decision" value="create" />
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={fid("name")} label="Product name" hint="Without the brand or size." error={errors.name}>
          <Input id={fid("name")} name="name" required defaultValue={review.listing.name} {...a11y(fid("name"), errors.name)} />
        </Field>
        <Field id={fid("brand")} label="Brand" optional error={errors.brand}>
          <Input id={fid("brand")} name="brand" defaultValue={review.listing.brand ?? ""} {...a11y(fid("brand"), errors.brand)} />
        </Field>
        <Field id={fid("size")} label="Package size" optional hint="Empty for products sold by the piece." error={errors.size}>
          <Input id={fid("size")} name="size" defaultValue={review.listing.size ?? ""} {...a11y(fid("size"), errors.size)} />
        </Field>
        <Field id={fid("category")} label="Category" error={errors.categoryId}>
          <NativeSelect id={fid("category")} name="categoryId" required defaultValue="" className="w-full" {...a11y(fid("category"), errors.categoryId)}>
            <NativeSelectOption value="">Choose a category</NativeSelectOption>
            {categories.map((top) => (
              <NativeSelectOptGroup key={top.id} label={top.name}>
                <NativeSelectOption value={top.id}>{top.name}</NativeSelectOption>
                {top.children.map((child) => (
                  <NativeSelectOption key={child.id} value={child.id}>
                    {child.name}
                  </NativeSelectOption>
                ))}
              </NativeSelectOptGroup>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">
        {review.listing.barcode ? `The barcode ${review.listing.barcode} is added to the product. ` : ""}It is sold in {review.retailer?.countryCode ?? "the retailer's country"} and shown on the website once created.
      </p>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create product and link"}
        </Button>
      </div>
    </form>
  );
}
