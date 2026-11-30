"use client";

import { type FormEvent, startTransition, useActionState } from "react";
import type { FormState } from "@/features/admin/form-state";
import { IDLE_FORM_STATE } from "@/features/admin/form-state";

/**
 * useActionState for long admin forms. React resets a `<form action>` after every submission,
 * which would wipe what the admin typed when the API reports a validation error. Submitting
 * through onSubmit keeps the entered values; `formAction` still works before hydration.
 */
export function useFormAction(action: (state: FormState, formData: FormData) => Promise<FormState>) {
  const [state, formAction, pending] = useActionState(action, IDLE_FORM_STATE);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => formAction(formData));
  };
  return { state, formAction, pending, onSubmit };
}
