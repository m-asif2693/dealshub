import { CheckIcon, MinusIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { VerdictBadge } from "@/components/admin/status-badges";
import type { MatchCandidate } from "@/types/admin";

function Reasons({ items, kind }: { items: string[]; kind: "reason" | "difference" | "conflict" }) {
  if (items.length === 0) return null;
  const Icon = kind === "reason" ? CheckIcon : kind === "difference" ? MinusIcon : XIcon;
  const label = kind === "reason" ? "Agrees" : kind === "difference" ? "Differs" : "Rules out a match";
  return (
    <ul aria-label={label} className="grid gap-0.5 text-xs">
      {items.map((item) => (
        <li key={item} className={`flex items-start gap-1.5 ${kind === "conflict" ? "text-destructive" : "text-muted-foreground"}`}>
          <Icon className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Catalogue products the matcher compared with something, with the reasons for its verdict.
 * With `selectable`, each product gets a "this is different" checkbox (name="distinctFrom").
 */
export function MatchCandidateList({ candidates, selectable = false }: { candidates: MatchCandidate[]; selectable?: boolean }) {
  return (
    <ul className="grid gap-3">
      {candidates.map((candidate) => {
        const checkboxId = `distinct-${candidate.product.id}`;
        return (
          <li key={candidate.product.id} className="grid gap-2 rounded-lg border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={candidate.product.adminPath}
                target={selectable ? "_blank" : undefined}
                rel={selectable ? "noopener" : undefined}
                className="font-medium text-primary underline-offset-4 hover:underline"
              >
                {candidate.product.displayName}
              </Link>
              {candidate.product.size ? <span className="text-sm text-muted-foreground">{candidate.product.size}</span> : null}
              <VerdictBadge verdict={candidate.verdict} />
              <span className="text-xs text-muted-foreground tabular-nums">{Math.round(candidate.score * 100)}% match</span>
              {candidate.product.archived ? <span className="text-xs text-muted-foreground">(archived)</span> : null}
            </div>
            {candidate.product.barcodes.length > 0 ? (
              <p className="text-xs text-muted-foreground">Barcodes: {candidate.product.barcodes.join(", ")}</p>
            ) : null}
            <Reasons items={candidate.reasons} kind="reason" />
            <Reasons items={candidate.differences} kind="difference" />
            <Reasons items={candidate.conflicts} kind="conflict" />
            {selectable ? (
              <div className="flex items-start gap-2 pt-1">
                <input
                  id={checkboxId}
                  type="checkbox"
                  name="distinctFrom"
                  value={candidate.product.id}
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                />
                <label htmlFor={checkboxId} className="text-sm font-medium leading-tight">
                  I checked: the new product is different from this one
                </label>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
