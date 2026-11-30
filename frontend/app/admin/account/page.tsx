import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminContentSkeleton } from "@/components/admin/admin-shell";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { AdminPageHeader } from "@/components/admin/page-header";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { logoutEverywhereAction } from "@/features/auth/actions";
import { formatDateTime } from "@/lib/format";
import { getCurrentUser } from "@/services/server/session";
import { ROLE_LABELS } from "@/types/auth";

export const metadata: Metadata = { title: "Account" };

export default function AccountPage() {
  return (
    <div className="grid max-w-3xl gap-8">
      <AdminPageHeader title="Your account" />
      <Suspense fallback={<AdminContentSkeleton />}>
        <Account />
      </Suspense>
    </div>
  );
}

async function Account() {
  const user = await getCurrentUser();
  if (!user) return null;
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_1fr]">
            <dt className="text-muted-foreground">Name</dt>
            <dd>{user.name}</dd>
            <dt className="text-muted-foreground">Email</dt>
            <dd>{user.email}</dd>
            <dt className="text-muted-foreground">Role</dt>
            <dd>{ROLE_LABELS[user.role]}</dd>
            <dt className="text-muted-foreground">Signed in</dt>
            <dd>{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "—"}</dd>
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>Your other sessions are signed out when the password changes.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Sessions</CardTitle>
          <CardDescription>Sign out on every device and browser, including this one.</CardDescription>
        </CardHeader>
        <CardContent>
          <ConfirmAction
            action={logoutEverywhereAction}
            fields={{}}
            triggerLabel="Sign out everywhere"
            title="Sign out on all devices?"
            description="You will need to sign in again on every device, including this one."
            confirmLabel="Sign out everywhere"
            destructive
          />
        </CardContent>
      </Card>
    </>
  );
}
