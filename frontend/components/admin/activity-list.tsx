import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import type { AuditLogEntry } from "@/types/admin";
import { ROLE_LABELS, type UserRole } from "@/types/auth";

const ACTION_LABELS: Record<string, string> = {
  "retailer.created": "created retailer",
  "retailer.updated": "updated retailer",
  "retailer.archived": "archived retailer",
  "retailer.restored": "restored retailer",
  "retailer.deleted": "deleted retailer",
  "retailer.logo_uploaded": "uploaded a logo for retailer",
  "retailer.logo_removed": "removed the logo of retailer",
  "store.created": "created store",
  "store.updated": "updated store",
  "store.archived": "archived store",
  "store.restored": "restored store",
  "user.created": "created account",
  "user.updated": "updated account",
  "user.password_changed": "changed the password of account",
  "user.sessions_revoked": "signed out all sessions of account",
  "category.created": "created category",
  "category.updated": "updated category",
  "category.reordered": "reordered category",
  "category.deleted": "deleted category",
  "category.image_uploaded": "uploaded an image for category",
  "category.image_removed": "removed the image of category",
  "product.created": "created product",
  "product.updated": "updated product",
  "product.archived": "archived product",
  "product.restored": "restored product",
  "product.deleted": "deleted product",
  "product.image_uploaded": "uploaded an image for product",
  "product.image_removed": "removed the image of product",
  "product.merged": "merged duplicate product",
  "product.merge_received": "merged a duplicate into product",
  "match_review.resolved": "resolved the match review",
  "deal.created": "entered a deal for",
  "deal.updated": "updated the deal for",
  "deal.approved": "approved the deal for",
  "deal.rejected": "rejected the deal for",
  "deal.verified": "verified the price of the deal for",
  "deal.marked_unverified": "marked as unverified the deal for",
  "deal.expired": "ended the deal for",
  "deal.deleted": "deleted the deal for",
  "source.created": "recorded source",
  "source.updated": "updated source",
  "source.deleted": "deleted source",
  "source.permission_approved": "approved the permission of source",
  "source.permission_denied": "denied the permission of source",
  "source.permission_revoked": "revoked the permission of source",
  "source.enabled": "enabled source",
  "source.disabled": "disabled source",
  "source.run_requested": "started a collection of source",
  "listing_review.linked": "linked the collected listing",
  "listing_review.product_created": "created a product from the collected listing",
  "listing_review.ignored": "set aside the collected listing",
  "brand_alias.created": "added the brand spelling",
  "brand_alias.deleted": "removed the brand spelling",
  "flyer.created": "recorded flyer",
  "flyer.updated": "updated flyer",
  "flyer.published": "published flyer",
  "flyer.withdrawn": "withdrew flyer",
  "flyer.verified": "checked against the original the flyer",
  "flyer.deleted": "deleted flyer",
  "flyer.page_added": "added a page to flyer",
  "flyer.page_removed": "removed a page of flyer",
  "flyer.pages_reordered": "reordered the pages of flyer",
};

const ADMIN_PATHS: Partial<Record<AuditLogEntry["entityType"], string>> = {
  retailer: "/admin/retailers",
  store: "/admin/stores",
  category: "/admin/categories",
  product: "/admin/products",
  match_review: "/admin/matching",
  deal: "/admin/deals",
  source: "/admin/sources",
  listing_review: "/admin/matching/listings",
  flyer: "/admin/flyers",
};

function actorName(entry: AuditLogEntry): string {
  if (entry.actor.name) return entry.actor.name;
  if (entry.actor.label) return `System (${entry.actor.label})`;
  return ROLE_LABELS[entry.actor.role as UserRole] ?? "Someone";
}

/** The record the entry is about, linked to its admin page while it still exists. */
function Subject({ entry }: { entry: AuditLogEntry }) {
  const value = entry.newValue ?? entry.previousValue ?? {};
  const name = typeof value.name === "string" ? value.name : typeof value.email === "string" ? value.email : null;
  const label = name ? `“${name}”` : `#${entry.entityId.slice(-6)}`;
  const base = ADMIN_PATHS[entry.entityType];
  if (!base || entry.action.endsWith(".deleted")) return <span>{label}</span>;
  const href = `${base}/${entry.entityId}`;
  return (
    <Link href={href} className="font-medium underline-offset-4 hover:underline">
      {label}
    </Link>
  );
}

/** Changed fields for an update, e.g. "enabled, hours". */
function changedFields(entry: AuditLogEntry): string | null {
  if (!entry.action.endsWith(".updated") || !entry.newValue) return null;
  // `name` labels every entry; it is a change only when it differs.
  const keys = Object.keys(entry.newValue).filter((key) => key !== "name" || entry.previousValue?.name !== entry.newValue?.name);
  return keys.length > 0 ? keys.join(", ") : null;
}

/** Human-readable audit trail entries. */
export function ActivityList({ entries, emptyText = "No activity recorded yet." }: { entries: AuditLogEntry[]; emptyText?: string }) {
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">{emptyText}</p>;
  return (
    <ol className="divide-y rounded-xl border">
      {entries.map((entry) => {
        const fields = changedFields(entry);
        return (
          <li key={entry.id} className="flex flex-col gap-0.5 px-4 py-3 text-sm sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
            <span>
              <span className="font-medium">{actorName(entry)}</span> {ACTION_LABELS[entry.action] ?? entry.action} <Subject entry={entry} />
              {fields ? <span className="text-muted-foreground"> ({fields})</span> : null}
            </span>
            <time dateTime={entry.createdAt} className="shrink-0 text-xs text-muted-foreground">
              {formatDateTime(entry.createdAt)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
