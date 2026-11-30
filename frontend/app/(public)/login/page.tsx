import { CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard, GoogleButton } from "@/components/account/auth-card";
import { LoginForm } from "@/components/auth/login-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { safeNextPath } from "@/lib/auth/redirects";
import { getAuthOptions } from "@/services/server/shopper-service";
import { can, getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

const GOOGLE_MESSAGES: Record<string, string> = {
  cancelled: "Google sign-in was cancelled.",
  expired: "That Google sign-in took too long or was started in another window. Please try again.",
  failed: "Google sign-in didn't work. Please try again, or use your email and password.",
  staff: "Staff accounts sign in with their email and password.",
  suspended: "This account is suspended. Contact DealsHub support.",
  unavailable: "Google sign-in isn't available right now.",
};

/** Sign-in for shoppers and staff. */
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthCard title="Sign in" description="Save products and stores, track prices and build shopping lists.">
      <Suspense fallback={<LoginSkeleton />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

async function LoginContent({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const rawNext = one(params.next);
  const next = rawNext ? safeNextPath(rawNext, "") : "";
  const [user, options] = await Promise.all([getCurrentUser(), getAuthOptions()]);
  if (user) {
    if (can(user, "admin:access")) redirect(next || "/admin");
    redirect(next && !next.startsWith("/admin") ? next : (user.location?.path ?? "/account"));
  }
  const google = one(params.google);

  return (
    <div className="grid gap-4">
      {params.signedOut ? (
        <Alert>
          <CircleCheckIcon aria-hidden />
          <AlertDescription>You have been signed out.</AlertDescription>
        </Alert>
      ) : null}
      {params.accountDeleted ? (
        <Alert>
          <CircleCheckIcon aria-hidden />
          <AlertDescription>Your account and everything in it were deleted.</AlertDescription>
        </Alert>
      ) : null}
      {params.reset ? (
        <Alert>
          <CircleCheckIcon aria-hidden />
          <AlertDescription>Your password was changed. Sign in with the new one.</AlertDescription>
        </Alert>
      ) : null}
      {google && GOOGLE_MESSAGES[google] ? (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden />
          <AlertDescription>{GOOGLE_MESSAGES[google]}</AlertDescription>
        </Alert>
      ) : null}
      <LoginForm next={next} />
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        {options.passwordResetEnabled ? (
          <Link href="/forgot-password" className="text-primary underline-offset-4 hover:underline">
            Forgot your password?
          </Link>
        ) : (
          <span />
        )}
        <Link href={next ? `/register?next=${encodeURIComponent(next)}` : "/register"} className="font-medium text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </div>
      {options.googleEnabled ? (
        <>
          <p className="text-center text-xs text-muted-foreground">or</p>
          <GoogleButton next={next || undefined} />
        </>
      ) : null}
    </div>
  );
}

function LoginSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
    </div>
  );
}
