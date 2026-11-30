"use client";

import { useActionState, useId } from "react";
import { FormMessage } from "@/components/admin/form-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createBrandAliasAction } from "@/features/admin/source-actions";
import { IDLE_FORM_STATE } from "@/features/admin/form-state";

/** Adds another spelling of a catalogue brand. */
export function BrandAliasForm({ brands }: { brands: string[] }) {
  const [state, formAction, pending] = useActionState(createBrandAliasAction, IDLE_FORM_STATE);
  const listId = useId();
  return (
    <form action={formAction} className="grid gap-3 rounded-xl border p-4">
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="grid gap-1.5 text-sm font-medium">
          Spelling used by retailers
          <Input name="alias" required maxLength={80} placeholder="PC" aria-invalid={state.fieldErrors?.alias ? true : undefined} />
          {state.fieldErrors?.alias ? <span className="text-xs font-medium text-destructive">{state.fieldErrors.alias}</span> : null}
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Catalogue brand
          <Input name="brand" required maxLength={80} list={listId} placeholder="President's Choice" aria-invalid={state.fieldErrors?.brand ? true : undefined} />
          {state.fieldErrors?.brand ? <span className="text-xs font-medium text-destructive">{state.fieldErrors.brand}</span> : null}
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Add spelling"}
        </Button>
      </div>
      <datalist id={listId}>
        {brands.map((brand) => (
          <option key={brand} value={brand} />
        ))}
      </datalist>
    </form>
  );
}
