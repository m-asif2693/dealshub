"use client";

import { useEffect, useRef } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFormAction } from "@/components/admin/use-form-action";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { uploadRetailerLogoAction } from "@/features/admin/retailer-actions";
import { LOGO_PERMISSION_LABELS, type LogoPermissionBasis } from "@/types/admin";

const FILE_HINT = "PNG, JPEG or WebP, up to 2 MB. It is re-encoded and resized to at most 512 × 512 pixels.";

/**
 * Logos are trademarks: an upload requires a recorded reason why DealsHub may display it.
 * Without a logo, the site shows the retailer's name.
 */
export function RetailerLogoForm({ retailerId, hasLogo }: { retailerId: string; hasLogo: boolean }) {
  const fid = useFieldIds("logo");
  const { state, formAction, pending, onSubmit } = useFormAction(uploadRetailerLogoAction);
  const formRef = useRef<HTMLFormElement>(null);
  const errors = state.fieldErrors ?? {};

  // Keep the chosen file after an error; clear the form once the upload succeeded.
  useEffect(() => {
    if (state.status === "success") formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="grid gap-4">
      <input type="hidden" name="retailerId" value={retailerId} />
      <FormMessage state={state} />
      <Field id={fid("file")} label={hasLogo ? "Replace logo" : "Logo image"} hint={FILE_HINT} error={errors.logo}>
        <Input
          id={fid("file")}
          name="logo"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          required
          aria-invalid={errors.logo ? true : undefined}
          aria-describedby={describedBy(fid("file"), { hint: FILE_HINT, error: errors.logo })}
        />
      </Field>
      <Field id={fid("basis")} label="Why may DealsHub display this logo?" error={errors.permissionBasis}>
        <NativeSelect
          id={fid("basis")}
          name="permissionBasis"
          required
          defaultValue=""
          className="w-full"
          aria-invalid={errors.permissionBasis ? true : undefined}
          aria-describedby={describedBy(fid("basis"), { error: errors.permissionBasis })}
        >
          <NativeSelectOption value="" disabled>
            Choose a reason
          </NativeSelectOption>
          {(Object.keys(LOGO_PERMISSION_LABELS) as LogoPermissionBasis[]).map((basis) => (
            <NativeSelectOption key={basis} value={basis}>
              {LOGO_PERMISSION_LABELS[basis]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field id={fid("notes")} label="Permission notes" optional error={errors.permissionNotes}>
        <Textarea id={fid("notes")} name="permissionNotes" rows={2} maxLength={1000} placeholder="Where the permission is documented" />
      </Field>
      <div className="grid gap-1">
        <CheckboxField
          id={fid("confirm")}
          name="permissionConfirmed"
          label="I confirm DealsHub has permission to display this logo."
        />
        {errors.permissionConfirmed ? <p className="text-xs font-medium text-destructive">{errors.permissionConfirmed}</p> : null}
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Uploading…" : "Upload logo"}
        </Button>
      </div>
    </form>
  );
}
