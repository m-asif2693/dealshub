import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthCard, GoogleButton } from "@/components/account/auth-card";
import { RegisterForm } from "@/components/account/auth-forms";
import { cityChoiceValue } from "@/components/account/city-choice";
import { Skeleton } from "@/components/ui/skeleton";
import { LOCATION_COOKIE, parseLocationCookie } from "@/features/location/location-cookie";
import { safeNextPath } from "@/lib/auth/redirects";
import { getLocationTree } from "@/services/server/location-service";
import { getAuthOptions } from "@/services/server/shopper-service";
import { getCurrentUser } from "@/services/server/session";

export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false, follow: false },
};

export default function RegisterPage({ searchParams }: PageProps<"/register">) {
  return (
    <AuthCard title="Create an account" description="Free. Save products and stores, track prices, and build shopping lists priced at the stores near you.">
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <RegisterContent searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function RegisterContent({ searchParams }: { searchParams: PageProps<"/register">["searchParams"] }) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const next = rawNext ? safeNextPath(rawNext, "") : "";
  const user = await getCurrentUser();
  if (user) redirect(user.location?.path ?? "/account");
  const [tree, options, cookieStore] = await Promise.all([getLocationTree(), getAuthOptions(), cookies()]);
  const saved = parseLocationCookie(cookieStore.get(LOCATION_COOKIE)?.value);
  return (
    <div className="grid gap-4">
      <RegisterForm tree={tree} defaultCity={saved ? cityChoiceValue(saved.country, saved.region, saved.city) : undefined} next={next || undefined} />
      {options.googleEnabled ? (
        <>
          <p className="text-center text-xs text-muted-foreground">or</p>
          <GoogleButton next={next || undefined} />
        </>
      ) : null}
      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
      <p className="text-xs text-muted-foreground">
        We keep only what your account needs: your name, email, city (and postal code if you add one), and the lists, favourites and price
        alerts you create. You can delete your account and all of it at any time.
      </p>
    </div>
  );
}
