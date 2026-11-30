"use client";

import { useState } from "react";
import { CheckboxField } from "@/components/admin/checkbox-field";
import { describedBy, Field } from "@/components/admin/field";
import { FormMessage } from "@/components/admin/form-message";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { useFormAction } from "@/components/admin/use-form-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { decidePermissionAction } from "@/features/admin/source-actions";
import type { AdminSource } from "@/types/sources";

type Decision = "approved" | "denied" | "revoked";

const DECISION_LABELS: Record<Decision, string> = {
  approved: "Approve",
  denied: "Deny",
  revoked: "Revoke",
};

/**
 * A super admin's decision on a source's permission record (docs/DATA_COLLECTION.md §1): terms
 * and robots.txt reviewed, what is allowed, and the evidence. Revoking stops collection at once.
 */
export function PermissionForm({ source }: { source: AdminSource }) {
  const fid = useFieldIds("permission");
  const { state, formAction, pending, onSubmit } = useFormAction(decidePermissionAction);
  const errors = state.fieldErrors ?? {};
  const choices: Decision[] = source.permission.status === "approved" ? ["approved", "revoked"] : ["approved", "denied"];
  const [decision, setDecision] = useState<Decision>(choices[0]!);
  const permission = source.permission;
  const website = source.collectionMethod === "permitted_scraping";

  return (
    <form action={formAction} onSubmit={onSubmit} className="grid gap-5">
      <input type="hidden" name="sourceId" value={source.id} />
      <FormMessage state={state} />
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Decision</legend>
        <div className="flex flex-wrap gap-4">
          {choices.map((choice) => (
            <label key={choice} className="flex items-center gap-2 text-sm">
              <input type="radio" name="decision" value={choice} checked={decision === choice} onChange={() => setDecision(choice)} className="size-4 accent-primary" />
              {DECISION_LABELS[choice]}
            </label>
          ))}
        </div>
      </fieldset>

      {decision === "approved" ? (
        <>
          <div className="grid gap-3">
            <CheckboxField
              id={fid("automated")}
              name="automatedCollectionAllowed"
              defaultChecked={permission.automatedCollectionAllowed}
              label="Automated collection is allowed"
              hint="The source allows a program to read it (API terms, feed agreement or written permission)."
            />
            <CheckboxField
              id={fid("redistribution")}
              name="redistributionAllowed"
              defaultChecked={permission.redistributionAllowed}
              label="Publishing the data is allowed"
              hint="DealsHub may show the prices and product details to the public, and this source's flyer pages. Publicly visible is not the same as allowed."
            />
            <CheckboxField
              id={fid("history")}
              name="historicalAccessAllowed"
              defaultChecked={permission.historicalAccessAllowed}
              label="Past flyers may stay listed"
              hint="Flyers from this source stay on the website after they end (only together with publishing)."
            />
            <CheckboxField
              id={fid("restrictions")}
              name="accessRestrictions"
              defaultChecked={permission.accessRestrictions}
              label="The source has logins, paywalls, CAPTCHAs or anti-bot measures"
              hint="Such sources are never collected from their website; only an official API or a feed can be used."
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={fid("terms")} label="Terms or agreement" optional error={errors.termsUrl}>
              <Input id={fid("terms")} name="termsUrl" type="url" placeholder="https://" defaultValue={permission.termsUrl ?? ""} aria-describedby={describedBy(fid("terms"), { error: errors.termsUrl })} />
            </Field>
            <Field id={fid("reviewed")} label="Terms reviewed on" error={errors.termsReviewedAt}>
              <Input id={fid("reviewed")} name="termsReviewedAt" type="date" defaultValue={permission.termsReviewedAt ?? ""} aria-describedby={describedBy(fid("reviewed"), { error: errors.termsReviewedAt })} />
            </Field>
            {website ? (
              <Field id={fid("robots")} label="robots.txt reviewed on" error={errors.robotsTxtReviewedAt}>
                <Input id={fid("robots")} name="robotsTxtReviewedAt" type="date" defaultValue={permission.robotsTxtReviewedAt ?? ""} aria-describedby={describedBy(fid("robots"), { error: errors.robotsTxtReviewedAt })} />
              </Field>
            ) : null}
          </div>
          <Field id={fid("evidence")} label="Evidence of permission" hint="How permission was given: an agreement, an email, the API's terms…" error={errors.evidence}>
            <Textarea id={fid("evidence")} name="evidence" rows={3} maxLength={2000} defaultValue={permission.evidence ?? ""} aria-describedby={describedBy(fid("evidence"), { hint: "x", error: errors.evidence })} />
          </Field>
        </>
      ) : null}

      <Field id={fid("notes")} label={decision === "approved" ? "Notes" : "Reason"} optional={decision === "approved"} error={errors.notes}>
        <Textarea id={fid("notes")} name="notes" rows={2} maxLength={1000} aria-describedby={describedBy(fid("notes"), { error: errors.notes })} />
      </Field>

      <div>
        <Button type="submit" variant={decision === "approved" ? "default" : "destructive"} disabled={pending}>
          {pending ? "Saving…" : `${DECISION_LABELS[decision]} permission`}
        </Button>
      </div>
    </form>
  );
}
