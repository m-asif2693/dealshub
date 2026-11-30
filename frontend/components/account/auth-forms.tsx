"use client";

import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { CityChoice } from "@/components/account/city-choice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { registerAction, requestPasswordResetAction, resetPasswordAction } from "@/features/auth/account-actions";
import type { LocationTreeCountry } from "@/types/location";

const PASSWORD_HINT = "At least 12 characters. A few unrelated words make a strong, memorable password.";

function a11y(id: string, error: string | undefined, hint?: string) {
  return { "aria-invalid": error ? true : undefined, "aria-describedby": describedBy(id, { hint, error }) };
}

export function RegisterForm({ tree, defaultCity, next }: { tree: LocationTreeCountry[]; defaultCity?: string | undefined; next?: string | undefined }) {
  const { state, formAction, pending, onSubmit } = useFormAction(registerAction);
  const errors = state.fieldErrors ?? {};
  const fid = useFieldIds("register");
  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-4">
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <FormMessage state={state} />
      <Field id={fid("name")} label="Name" error={errors.name}>
        <Input id={fid("name")} name="name" autoComplete="name" required maxLength={100} {...a11y(fid("name"), errors.name)} />
      </Field>
      <Field id={fid("email")} label="Email" error={errors.email}>
        <Input id={fid("email")} name="email" type="email" autoComplete="email" required {...a11y(fid("email"), errors.email)} />
      </Field>
      <Field id={fid("password")} label="Password" hint={PASSWORD_HINT} error={errors.password}>
        <Input id={fid("password")} name="password" type="password" autoComplete="new-password" required {...a11y(fid("password"), errors.password, PASSWORD_HINT)} />
      </Field>
      <Field id={fid("confirmPassword")} label="Repeat the password" error={errors.confirmPassword}>
        <Input id={fid("confirmPassword")} name="confirmPassword" type="password" autoComplete="new-password" required {...a11y(fid("confirmPassword"), errors.confirmPassword)} />
      </Field>
      <Field id={fid("city")} label="Your city" hint="Prices, lists and price alerts use this city. You can change it any time." error={errors.city}>
        <CityChoice id={fid("city")} name="city" tree={tree} defaultValue={defaultCity} error={errors.city} hint="Prices, lists and price alerts use this city." />
      </Field>
      <Field id={fid("postalCode")} label="Postal or ZIP code" optional hint="Not required. Never shared." error={errors.postalCode}>
        <Input id={fid("postalCode")} name="postalCode" autoComplete="postal-code" maxLength={12} className="max-w-40" {...a11y(fid("postalCode"), errors.postalCode, "Not required.")} />
      </Field>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Creating your account…" : "Create account"}
      </Button>
    </form>
  );
}

export function ForgotPasswordForm() {
  const { state, formAction, pending, onSubmit } = useFormAction(requestPasswordResetAction);
  const errors = state.fieldErrors ?? {};
  const fid = useFieldIds("forgot");
  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-4">
      <FormMessage state={state} />
      <Field id={fid("email")} label="Email" error={errors.email}>
        <Input id={fid("email")} name="email" type="email" autoComplete="email" required {...a11y(fid("email"), errors.email)} />
      </Field>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Sending…" : "Email me a reset link"}
      </Button>
    </form>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const { state, formAction, pending, onSubmit } = useFormAction(resetPasswordAction);
  const errors = state.fieldErrors ?? {};
  const fid = useFieldIds("reset");
  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-4">
      <input type="hidden" name="token" value={token} />
      <FormMessage state={state} />
      <Field id={fid("newPassword")} label="New password" hint={PASSWORD_HINT} error={errors.newPassword}>
        <Input id={fid("newPassword")} name="newPassword" type="password" autoComplete="new-password" required {...a11y(fid("newPassword"), errors.newPassword, PASSWORD_HINT)} />
      </Field>
      <Field id={fid("confirmPassword")} label="Repeat the new password" error={errors.confirmPassword}>
        <Input id={fid("confirmPassword")} name="confirmPassword" type="password" autoComplete="new-password" required {...a11y(fid("confirmPassword"), errors.confirmPassword)} />
      </Field>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Saving…" : "Set new password"}
      </Button>
    </form>
  );
}
