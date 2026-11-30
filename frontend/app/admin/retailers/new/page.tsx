import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { AdminPageHeader } from "@/components/admin/page-header";
import { RetailerForm } from "@/components/admin/retailer-form";
import { getAdminLocations } from "@/services/server/admin-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = { title: "Add retailer" };

export default function NewRetailerPage() {
  return (
    <div className="grid max-w-3xl gap-6">
      <AdminPageHeader
        title="Add retailer"
        description={
          <>
            A supermarket brand, e.g. a grocery chain. Add its branches under{" "}
            <Link href="/admin/stores" className="text-primary underline-offset-4 hover:underline">
              Stores
            </Link>
            .
          </>
        }
      />
      <Suspense fallback={<AdminContentSkeleton />}>
        <NewRetailer />
      </Suspense>
    </div>
  );
}

async function NewRetailer() {
  const [user, locations] = await Promise.all([getCurrentUser(), getAdminLocations()]);
  if (!can(user, "retailers:write")) {
    return <p className="text-sm text-muted-foreground">Your role can view retailers but not add them.</p>;
  }
  return <RetailerForm countries={locations.map(({ code, name, enabled }) => ({ code, name, enabled }))} />;
}
