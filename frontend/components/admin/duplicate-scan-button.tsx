"use client";

import { useActionState } from "react";
import { FormMessage } from "@/components/admin/form-message";
import { Button } from "@/components/ui/button";
import { IDLE_FORM_STATE } from "@/features/admin/form-state";
import { requestDuplicateScanAction } from "@/features/admin/match-review-actions";

/** Starts the catalogue-wide duplicate check now instead of waiting for the nightly run. */
export function DuplicateScanButton({ disabled }: { disabled?: boolean }) {
  const [state, formAction, pending] = useActionState(requestDuplicateScanAction, IDLE_FORM_STATE);
  return (
    <form action={formAction} className="grid justify-items-start gap-2">
      <Button type="submit" variant="outline" disabled={pending || disabled}>
        {pending ? "Starting…" : "Check for duplicates now"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
