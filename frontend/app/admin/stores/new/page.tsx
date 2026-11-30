import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { StoreForm } from "@/components/admin/store-form";
import { Button } from "@/components/ui/button";
import { getAdminLocations, listRetailerOptions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Add store" };

export default function NewStorePage({ searchParams }: PageProps<"/admin/stores/new">) {
  return (
    <div className="grid max-w-4xl gap-6">
      <AdminPageHeader
        title="Add store"
        description="Enter a real branch exactly as the retailer publishes it. The postal code must belong to the chosen city."
      />
      <Suspense fallback={<AdminContentSkeleton />}>
        <NewStore searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewStore({ searchParams }: { searchParams: PageProps<"/admin/stores/new">["searchParams"] }) {
  const params = await searchParams;
  const requested = Array.isArray(params.retailerId) ? params.retailerId[0] : params.retailerId;
  const [user, retailers, locations] = await Promise.all([getCurrentUser(), listRetailerOptions(), getAdminLocations()]);
  if (!can(user, "stores:write")) {
    return <p className="text-sm text-muted-foreground">Your role can view stores but not add them.</p>;
  }
  if (!retailers.some((retailer) => !retailer.archived)) {
    return (
      <div className="grid justify-items-start gap-3 text-sm">
        <p className="text-muted-foreground">Add a retailer first: every store belongs to a retailer.</p>
        <Button asChild>
          <Link href="/admin/retailers/new">Add retailer</Link>
        </Button>
      </div>
    );
  }
  return <StoreForm retailers={retailers} locations={locations} {...(requested ? { defaultRetailerId: requested } : {})} />;
}
