"use client";

import { useActionState } from "react";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IDLE_FORM_STATE } from "@/features/admin/form-state";
import { changePasswordAction } from "@/features/auth/actions";

const HINT = "At least 12 characters. A few unrelated words make a strong, memorable password.";

export function ChangePasswordForm() {
  const [state, dispatch, pending] = useActionState(changePasswordAction, IDLE_FORM_STATE);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={dispatch} className="grid max-w-md gap-4">
      <FormMessage state={state} />
      <Field id="currentPassword" label="Current password" error={errors.currentPassword}>
        <Input
          id="currentPassword"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={errors.currentPassword ? true : undefined}
          aria-describedby={describedBy("currentPassword", { error: errors.currentPassword })}
        />
      </Field>
      <Field id="newPassword" label="New password" hint={HINT} error={errors.newPassword}>
        <Input
          id="newPassword"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
          aria-invalid={errors.newPassword ? true : undefined}
          aria-describedby={describedBy("newPassword", { hint: HINT, error: errors.newPassword })}
        />
      </Field>
      <Field id="confirmPassword" label="Repeat the new password" error={errors.confirmPassword}>
        <Input
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          required
          aria-invalid={errors.confirmPassword ? true : undefined}
          aria-describedby={describedBy("confirmPassword", { error: errors.confirmPassword })}
        />
      </Field>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Change password"}
        </Button>
      </div>
    </form>
  );
}
