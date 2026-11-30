"use client";

import { type ReactNode, useActionState, useState } from "react";
import { FormMessage } from "@/components/admin/form-message";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { type FormState, IDLE_FORM_STATE } from "@/features/admin/form-state";

interface ConfirmActionProps {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  /** Hidden form fields sent with the action (e.g. the record id). */
  fields: Record<string, string>;
  triggerLabel: string;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** Extra form controls shown in the dialog (e.g. a reason). */
  children?: ReactNode;
  triggerVariant?: "default" | "outline" | "destructive" | "secondary";
}

/**
 * A button that asks for confirmation before running a Server Action (archive, delete,
 * remove...). Errors are shown inside the dialog; success messages below the button.
 */
export function ConfirmAction({ action, fields, triggerLabel, title, description, confirmLabel, destructive, children, triggerVariant }: ConfirmActionProps) {
  const [open, setOpen] = useState(false);
  const [state, dispatch, pending] = useActionState(async (previous: FormState, formData: FormData) => {
    const result = await action(previous, formData);
    if (result.status === "success") setOpen(false);
    return result;
  }, IDLE_FORM_STATE);

  return (
    <div className="grid gap-2">
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogTrigger asChild>
          <Button type="button" variant={triggerVariant ?? (destructive ? "destructive" : "outline")}>
            {triggerLabel}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <form action={dispatch} className="grid gap-4">
            {Object.entries(fields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <AlertDialogHeader>
              <AlertDialogTitle>{title}</AlertDialogTitle>
              <AlertDialogDescription>{description}</AlertDialogDescription>
            </AlertDialogHeader>
            {children}
            {state.status === "error" ? <FormMessage state={state} /> : null}
            <AlertDialogFooter>
              <AlertDialogCancel type="button" disabled={pending}>
                Cancel
              </AlertDialogCancel>
              <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>
                {pending ? "Working…" : confirmLabel}
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
      {state.status === "success" ? <FormMessage state={state} /> : null}
    </div>
  );
}
