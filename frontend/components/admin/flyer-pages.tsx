"use client";

import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useActionState, useEffect, useRef } from "react";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { moveFlyerPageAction, removeFlyerPageAction, uploadFlyerPageAction } from "@/features/admin/flyer-actions";
import { IDLE_FORM_STATE } from "@/features/admin/form-state";
import { formatBytes } from "@/lib/format";
import type { AdminFlyerPage } from "@/types/flyers";

const FILE_HINT = "One page at a time: PNG, JPEG or WebP, up to 8 MB. It is re-encoded (metadata removed) into a readable page image and a thumbnail.";

/** Adds a page image (the API accepts it only when the flyer's source permits redistribution). */
export function FlyerPageUploadForm({ flyerId, nextNumber }: { flyerId: string; nextNumber: number }) {
  const { state, formAction, pending, onSubmit } = useFormAction(uploadFlyerPageAction);
  const formRef = useRef<HTMLFormElement>(null);
  const id = useFieldIds("flyer-page");
  const error = state.fieldErrors?.image;

  useEffect(() => {
    if (state.status === "success") formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} onSubmit={onSubmit} className="grid gap-3">
      <input type="hidden" name="flyerId" value={flyerId} />
      <FormMessage state={state} />
      <Field id={id("file")} label={`Page ${nextNumber}`} hint={FILE_HINT} error={error}>
        <Input
          id={id("file")}
          name="image"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id("file"), { hint: FILE_HINT, error })}
        />
      </Field>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Uploading…" : "Add page"}
        </Button>
      </div>
    </form>
  );
}

function MoveButton({ flyerId, page, direction, disabled }: { flyerId: string; page: AdminFlyerPage; direction: "up" | "down"; disabled: boolean }) {
  const [state, action, pending] = useActionState(moveFlyerPageAction, IDLE_FORM_STATE);
  const Icon = direction === "up" ? ArrowUpIcon : ArrowDownIcon;
  return (
    <form action={action}>
      <input type="hidden" name="flyerId" value={flyerId} />
      <input type="hidden" name="pageId" value={page.id} />
      <input type="hidden" name="direction" value={direction} />
      <Button type="submit" variant="outline" size="icon" disabled={disabled || pending} aria-label={`Move page ${page.number} ${direction}`}>
        <Icon aria-hidden />
      </Button>
      {state.status === "error" ? <FormMessage state={state} /> : null}
    </form>
  );
}

/** The flyer's pages in order, with controls to reorder and remove them. */
export function FlyerPageList({ flyerId, pages, canWrite }: { flyerId: string; pages: AdminFlyerPage[]; canWrite: boolean }) {
  return (
    <ol className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
      {pages.map((page, index) => (
        <li key={page.id} className="grid content-start gap-2 rounded-lg border p-2">
          <a href={page.url} target="_blank" rel="noopener noreferrer" className="block outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            {/* Re-encoded by the API; served from our own storage. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={page.thumbnailUrl}
              alt={`Page ${page.number}`}
              width={page.thumbnailWidth}
              height={page.thumbnailHeight}
              loading="lazy"
              className="h-auto w-full rounded bg-white"
            />
            <span className="sr-only">(opens the full page in a new tab)</span>
          </a>
          <p className="text-xs text-muted-foreground">
            Page {page.number} · {page.width}×{page.height} · {formatBytes(page.bytes)}
          </p>
          {canWrite ? (
            <div className="flex flex-wrap items-start gap-2">
              <MoveButton flyerId={flyerId} page={page} direction="up" disabled={index === 0} />
              <MoveButton flyerId={flyerId} page={page} direction="down" disabled={index === pages.length - 1} />
              <ConfirmAction
                action={removeFlyerPageAction}
                fields={{ flyerId, pageId: page.id }}
                triggerLabel="Remove"
                title={`Remove page ${page.number}?`}
                description="The page image is deleted from DealsHub's storage. The pages after it move up."
                confirmLabel="Remove page"
                destructive
              />
            </div>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
