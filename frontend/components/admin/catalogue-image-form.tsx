"use client";

import { useEffect, useRef } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import type { FormState } from "@/features/admin/form-state";
import { IMAGE_PERMISSION_LABELS, type ImagePermissionBasis } from "@/types/admin";

const FILE_HINT = "PNG, JPEG or WebP, up to 5 MB. It is re-encoded (metadata removed) into a page image and a thumbnail.";

interface CatalogueImageFormProps {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  /** Hidden fields identifying the record, e.g. { productId }. */
  fields: Record<string, string>;
  hasImage: boolean;
  /** Prefix for element ids (made unique per form instance). */
  idPrefix: string;
}

/**
 * Product and category photos are copyrighted: an upload records why DealsHub may display the
 * image. Without one, the website shows a neutral icon.
 */
export function CatalogueImageForm({ action, fields, hasImage, idPrefix }: CatalogueImageFormProps) {
  const { state, formAction, pending, onSubmit } = useFormAction(action);
  const formRef = useRef<HTMLFormElement>(null);
  const errors = state.fieldErrors ?? {};
  const id = useFieldIds(idPrefix);

  // Keep the chosen file after an error; clear the form once the upload succeeded.
  useEffect(() => {
    if (state.status === "success") formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="grid gap-4">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <FormMessage state={state} />
      <Field id={id("file")} label={hasImage ? "Replace image" : "Image"} hint={FILE_HINT} error={errors.image}>
        <Input
          id={id("file")}
          name="image"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          required
          aria-invalid={errors.image ? true : undefined}
          aria-describedby={describedBy(id("file"), { hint: FILE_HINT, error: errors.image })}
        />
      </Field>
      <Field id={id("basis")} label="Why may DealsHub display this image?" error={errors.permissionBasis}>
        <NativeSelect
          id={id("basis")}
          name="permissionBasis"
          required
          defaultValue=""
          className="w-full"
          aria-invalid={errors.permissionBasis ? true : undefined}
          aria-describedby={describedBy(id("basis"), { error: errors.permissionBasis })}
        >
          <NativeSelectOption value="" disabled>
            Choose a reason
          </NativeSelectOption>
          {(Object.keys(IMAGE_PERMISSION_LABELS) as ImagePermissionBasis[]).map((basis) => (
            <NativeSelectOption key={basis} value={basis}>
              {IMAGE_PERMISSION_LABELS[basis]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field id={id("source")} label="Source" optional hint="Where the image came from, e.g. the manufacturer's media page." error={errors.sourceUrl}>
        <Input
          id={id("source")}
          name="sourceUrl"
          type="url"
          placeholder="https://"
          aria-invalid={errors.sourceUrl ? true : undefined}
          aria-describedby={describedBy(id("source"), { hint: "source", error: errors.sourceUrl })}
        />
      </Field>
      <Field id={id("notes")} label="Permission notes" optional error={errors.permissionNotes}>
        <Textarea id={id("notes")} name="permissionNotes" rows={2} maxLength={1000} placeholder="Where the permission is documented" />
      </Field>
      <div className="grid gap-1">
        <CheckboxField id={id("confirm")} name="permissionConfirmed" label="I confirm DealsHub has permission to display this image." />
        {errors.permissionConfirmed ? <p className="text-xs font-medium text-destructive">{errors.permissionConfirmed}</p> : null}
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Uploading…" : "Upload image"}
        </Button>
      </div>
    </form>
  );
}
