import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { FlyerForm } from "@/components/admin/flyer-form";
import { AdminPageHeader } from "@/components/admin/page-header";
import { getAdminLocations, listRetailerOptions, listSourceOptions, listStoreOptions } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Add flyer" };

export default function NewFlyerPage() {
  return (
    <div className="grid max-w-4xl gap-6">
      <AdminPageHeader
        title="Add flyer"
        description="Record a retailer's flyer exactly as published: its dates, where it applies and the link to the original. It is saved as a draft; publish it once it is checked."
      />
      <Suspense fallback={<AdminContentSkeleton />}>
        <NewFlyer />
      </Suspense>
    </div>
  );
}

async function NewFlyer() {
  const user = await getCurrentUser();
  if (!can(user, "flyers:write")) {
    return <p className="text-sm text-muted-foreground">Your role can view flyers but not add them.</p>;
  }
  const [retailers, stores, locations, sources] = await Promise.all([listRetailerOptions(), listStoreOptions(), getAdminLocations(), listSourceOptions()]);
  return <FlyerForm retailers={retailers.filter((retailer) => !retailer.archived)} stores={stores} countries={locations} sources={sources} />;
}
