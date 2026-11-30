import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { BrandAliasForm } from "@/components/admin/brand-alias-form";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { MatchingNav } from "@/components/admin/matching-nav";
import { AdminPageHeader } from "@/components/admin/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { deleteBrandAliasAction } from "@/features/admin/source-actions";
import { listBrandAliases, listBrandSuggestions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Brand spellings" };

export default function BrandAliasesPage() {
  return (
    <div className="grid max-w-4xl gap-6">
      <AdminPageHeader
        title="Brand spellings"
        description="Other ways retailers write a catalogue brand, such as “PC” for “President's Choice”. Collected listings and the match checker read them as the brand. Capitals, accents and punctuation are already ignored."
      />
      <MatchingNav />
      <Suspense fallback={<AdminContentSkeleton />}>
        <Aliases />
      </Suspense>
    </div>
  );
}

async function Aliases() {
  const [user, aliases] = await Promise.all([getCurrentUser(), listBrandAliases()]);
  const canWrite = can(user, "products:write");
  const brands = canWrite ? await listBrandSuggestions() : [];
  return (
    <div className="grid gap-6">
      {canWrite ? <BrandAliasForm brands={brands} /> : null}
      {aliases.length === 0 ? (
        <p className="text-sm text-muted-foreground">No other spellings recorded.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Spelling</TableHead>
                <TableHead>Catalogue brand</TableHead>
                {canWrite ? (
                  <TableHead>
                    <span className="sr-only">Remove</span>
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {aliases.map((alias) => (
                <TableRow key={alias.id}>
                  <TableCell className="font-medium">{alias.alias}</TableCell>
                  <TableCell>{alias.brand}</TableCell>
                  {canWrite ? (
                    <TableCell className="text-right">
                      <ConfirmAction
                        action={deleteBrandAliasAction}
                        fields={{ aliasId: alias.id }}
                        triggerLabel="Remove"
                        title={`Remove “${alias.alias}”?`}
                        description="Listings with this spelling will no longer be read as the brand."
                        confirmLabel="Remove"
                        destructive
                      />
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
