import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { SourceForm } from "@/components/admin/source-form";
import { getSourceOptions, listRetailerOptions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Add source" };

export default function NewSourcePage({ searchParams }: PageProps<"/admin/sources/new">) {
  return (
    <div className="grid max-w-4xl gap-6">
      <AdminPageHeader
        title="Add source"
        description="Record where offers would come from. It stays disabled until a super admin approves its permission record."
      />
      <Suspense fallback={<AdminContentSkeleton />}>
        <NewSource searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewSource({ searchParams }: { searchParams: PageProps<"/admin/sources/new">["searchParams"] }) {
  const params = await searchParams;
  const retailerParam = Array.isArray(params.retailerId) ? params.retailerId[0] : params.retailerId;
  const [user, retailers, options] = await Promise.all([getCurrentUser(), listRetailerOptions(), getSourceOptions()]);
  if (!can(user, "sources:write")) {
    return <p className="text-sm text-muted-foreground">Your role can view sources but not add them.</p>;
  }
  return (
    <SourceForm
      retailers={retailers.filter((retailer) => !retailer.archived)}
      options={options}
      canApprove={can(user, "sources:approve")}
      {...(retailerParam && /^[a-f\d]{24}$/i.test(retailerParam) ? { defaultRetailerId: retailerParam } : {})}
    />
  );
}
