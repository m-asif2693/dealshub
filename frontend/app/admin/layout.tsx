import { ShieldXIcon } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AdminShell, AdminShellSkeleton } from "@/components/admin/admin-shell";
import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { logoutAction } from "@/features/auth/actions";
import { loginPath } from "@/lib/auth/redirects";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = {
  title: { default: "Admin", template: "%s | DealsHub Admin" },
  robots: { index: false, follow: false },
};

/**
 * The admin area. proxy.ts already sends visitors without a session to the sign-in page and
 * renews expiring sessions; this gate checks the user's role as reported by the API. Every
 * action and data read is authorised again by the API.
 */
export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense fallback={<AdminShellSkeleton />}>
      <AdminGate>{children}</AdminGate>
    </Suspense>
  );
}

async function AdminGate({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect(loginPath());
  if (!can(user, "admin:access")) {
    return (
      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-16 sm:px-6">
        <EmptyState
          icon={ShieldXIcon}
          title="You don't have access to the admin area"
          description={`You're signed in as ${user.email}. Ask a super admin if you need access.`}
          action={
            <form action={logoutAction}>
              <Button type="submit" variant="outline">
                Sign out
              </Button>
            </form>
          }
        />
      </main>
    );
  }
  return <AdminShell user={user}>{children}</AdminShell>;
}
