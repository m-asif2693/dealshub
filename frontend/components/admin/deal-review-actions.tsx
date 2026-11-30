"use client";

import { ConfirmAction } from "@/components/admin/confirm-action";
import { Field } from "@/components/admin/field";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Textarea } from "@/components/ui/textarea";
import { deleteDealAction, dealReviewAction } from "@/features/admin/deal-actions";
import type { AdminDeal } from "@/types/admin";

/**
 * The review decisions the deal's status allows (spec 21.7). The API decides again: a decision
 * made by someone else in the meantime wins, and the user is told.
 */
export function DealReviewActions({ deal, canReview, canWrite }: { deal: AdminDeal; canReview: boolean; canWrite: boolean }) {
  const fid = useFieldIds("deal-decision");
  const fields = (action: string) => ({ dealId: deal.id, action });
  const can = (action: AdminDeal["availableActions"][number]) => canReview && deal.availableActions.includes(action);
  const deletable = canWrite && (deal.status === "pending_review" || deal.status === "rejected") && !deal.publishedAt;
  if (!deal.availableActions.some((action) => can(action)) && !deletable) return null;

  return (
    <div className="flex flex-wrap items-start gap-2">
      {can("approve") ? (
        <ConfirmAction
          action={dealReviewAction}
          fields={fields("approve")}
          triggerVariant="default"
          triggerLabel="Approve"
          title="Approve this deal?"
          description="Check the price, the dates and any conditions against the source before approving. Approved deals go live on the website while the product, retailer and store are shown there."
          confirmLabel="Approve"
        />
      ) : null}
      {can("verify") ? (
        <ConfirmAction
          action={dealReviewAction}
          fields={fields("verify")}
          triggerLabel="Verify price"
          title="Is the price still correct?"
          description="Check the source again. Verifying records today's check, which is shown on the website, and keeps the deal from going stale."
          confirmLabel="Price is still correct"
        />
      ) : null}
      {can("mark_unverified") ? (
        <ConfirmAction
          action={dealReviewAction}
          fields={fields("mark_unverified")}
          triggerLabel="Mark as unverified"
          title="Mark this deal as unverified?"
          description="It leaves the website until a reviewer verifies it again."
          confirmLabel="Mark as unverified"
        >
          <Field id={fid("unverified-note")} label="What could not be confirmed?" optional>
            <Textarea id={fid("unverified-note")} name="note" maxLength={500} rows={2} />
          </Field>
        </ConfirmAction>
      ) : null}
      {can("expire") ? (
        <ConfirmAction
          action={dealReviewAction}
          fields={fields("expire")}
          triggerLabel="End now"
          title="End this deal now?"
          description="It leaves the website immediately. The record and its verified price history are kept."
          confirmLabel="End deal"
        />
      ) : null}
      {can("reject") ? (
        <ConfirmAction
          action={dealReviewAction}
          fields={fields("reject")}
          triggerLabel="Reject"
          destructive
          title="Reject this deal?"
          description="Rejected deals are never published. The person who entered it sees your reason."
          confirmLabel="Reject"
        >
          <Field id={fid("reject-note")} label="Reason">
            <Textarea id={fid("reject-note")} name="note" maxLength={500} rows={2} required />
          </Field>
        </ConfirmAction>
      ) : null}
      {deletable ? (
        <ConfirmAction
          action={deleteDealAction}
          fields={{ dealId: deal.id }}
          triggerLabel="Delete"
          destructive
          title="Delete this deal?"
          description="Only deals that were never published can be deleted. The audit log keeps a record of it."
          confirmLabel="Delete"
        />
      ) : null}
    </div>
  );
}
