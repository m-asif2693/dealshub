"use client";

import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { CityChoice } from "@/components/account/city-choice";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changeEmailAction, deleteAccountAction, updateProfileAction } from "@/features/shopper/actions";
import type { LocationTreeCountry } from "@/types/location";

function a11y(id: string, error: string | undefined, hint?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(id, { hint, error }) };
}

export function ProfileForm({
  name,
  tree,
  city,
  postalCode,
}: {
  name: string;
  tree: LocationTreeCountry[];
  city: string | undefined;
  postalCode: string | null;
}) {
  const fid = useFieldIds("profile");
  const { state, formAction, pending, onSubmit } = useFormAction(updateProfileAction);
  const errors = state.fieldErrors ?? {};
  const cityHint = "Favourites, price alerts and new lists use this city.";
  return (
    <form action={formAction} onSubmit={onSubmit} className="grid max-w-md gap-4">
      <FormMessage state={state} />
      <Field id={fid("name")} label="Name" error={errors.name}>
        <Input id={fid("name")} name="name" autoComplete="name" required maxLength={100} defaultValue={name} {...a11y(fid("name"), errors.name)} />
      </Field>
      <Field id={fid("city")} label="Your city" hint={cityHint} error={errors.cityChoice}>
        <CityChoice id={fid("city")} tree={tree} defaultValue={city} error={errors.cityChoice} hint={cityHint} allowNone="No city chosen" />
      </Field>
      <Field id={fid("postal")} label="Postal or ZIP code" optional error={errors.postalCode}>
        <Input id={fid("postal")} name="postalCode" autoComplete="postal-code" maxLength={12} className="max-w-40" defaultValue={postalCode ?? ""} {...a11y(fid("postal"), errors.postalCode)} />
      </Field>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}

export function ChangeEmailForm({ email }: { email: string }) {
  const fid = useFieldIds("email");
  const { state, formAction, pending, onSubmit } = useFormAction(changeEmailAction);
  const errors = state.fieldErrors ?? {};
  return (
    <form action={formAction} onSubmit={onSubmit} className="grid max-w-md gap-4">
      <FormMessage state={state} />
      <Field id={fid("email")} label="Email" error={errors.email}>
        <Input id={fid("email")} name="email" type="email" autoComplete="email" required defaultValue={email} {...a11y(fid("email"), errors.email)} />
      </Field>
      <Field id={fid("password")} label="Current password" error={errors.currentPassword}>
        <Input id={fid("password")} name="currentPassword" type="password" autoComplete="current-password" required {...a11y(fid("password"), errors.currentPassword)} />
      </Field>
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "Change email"}
        </Button>
      </div>
    </form>
  );
}

/** Permanent deletion, confirmed with the password (or by typing DELETE for Google-only accounts). */
export function DeleteAccountButton({ hasPassword }: { hasPassword: boolean }) {
  return (
    <ConfirmAction
      action={deleteAccountAction}
      fields={{}}
      triggerLabel="Delete my account"
      title="Delete your account?"
      description="Your account, favourites, price alerts and shopping lists are deleted for good. This cannot be undone."
      confirmLabel="Delete account"
      destructive
    >
      {hasPassword ? (
        <div className="grid gap-1.5">
          <Label htmlFor="delete-password">Your password</Label>
          <Input id="delete-password" name="currentPassword" type="password" autoComplete="current-password" required />
        </div>
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor="delete-confirm">Type DELETE to confirm</Label>
          <Input id="delete-confirm" name="confirm" autoComplete="off" required />
        </div>
      )}
    </ConfirmAction>
  );
}
