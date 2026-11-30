import { CircleCheckIcon, MapPinIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChangeEmailForm, DeleteAccountButton, ProfileForm } from "@/components/account/account-forms";
import { cityChoiceValue } from "@/components/account/city-choice";
import { ShopperPage } from "@/components/account/shopper-page";
import { ConfirmAction } from "@/components/admin/confirm-action";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { logoutEverywhereAction } from "@/features/auth/actions";
import { requireUser } from "@/features/shopper/require-user";
import { formatDate } from "@/lib/format";
import { getLocationTree } from "@/services/server/location-service";
import { can } from "@/services/server/session";

export const metadata: Metadata = { title: "Your account", robots: { index: false, follow: false } };

export default function AccountPage({ searchParams }: PageProps<"/account">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-10 h-96 w-full max-w-5xl" />}>
      <Account searchParams={searchParams} />
    </Suspense>
  );
}

async function Account({ searchParams }: { searchParams: PageProps<"/account">["searchParams"] }) {
  const [user, params, tree] = await Promise.all([requireUser("/account"), searchParams, getLocationTree()]);
  const staff = can(user, "admin:access");
  const location = user.location;

  return (
    <ShopperPage title="Your account" current="/account" description={`Member since ${formatDate(user.createdAt)}.`}>
      {params.setup && !location ? (
        <Alert>
          <MapPinIcon aria-hidden />
          <AlertDescription>Welcome! Choose your city so prices, lists and price alerts show the stores near you.</AlertDescription>
        </Alert>
      ) : null}
      {params.welcome ? (
        <Alert>
          <CircleCheckIcon aria-hidden />
          <AlertDescription>Your account is ready.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>
            {location ? (
              <>
                Your city:{" "}
                <Link href={location.path} className="font-medium text-primary underline-offset-4 hover:underline">
                  {location.city.name}, {location.region.name}
                </Link>
              </>
            ) : (
              "No city chosen yet."
            )}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm
            name={user.name}
            tree={tree}
            city={location ? cityChoiceValue(location.country.slug, location.region.slug, location.city.slug) : undefined}
            postalCode={location?.postalCode ?? null}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Email and password</CardTitle>
          <CardDescription>
            You sign in with {user.email}
            {user.googleLinked ? " or with Google" : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-8">
          {user.hasPassword ? (
            <>
              <ChangeEmailForm email={user.email} />
              <div className="grid gap-3">
                <h3 className="font-medium">Change password</h3>
                <ChangePasswordForm />
              </div>
            </>
          ) : (
            <p className="text-sm">
              Your account uses Google sign-in. To also sign in with a password or to change your email, first{" "}
              <Link href="/forgot-password" className="font-medium text-primary underline-offset-4 hover:underline">
                set a password with a reset link
              </Link>
              .
            </p>
          )}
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

      <Card>
        <CardHeader>
          <CardTitle>Delete account</CardTitle>
          <CardDescription>
            {staff
              ? "Staff accounts are removed by a super admin."
              : "Deletes your account with your favourites, price alerts and shopping lists. Prices and deals on DealsHub are not affected."}
          </CardDescription>
        </CardHeader>
        {staff ? null : (
          <CardContent>
            <DeleteAccountButton hasPassword={user.hasPassword} />
          </CardContent>
        )}
      </Card>
    </ShopperPage>
  );
}
