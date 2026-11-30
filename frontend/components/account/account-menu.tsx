import { LogOutIcon } from "lucide-react";
import Link from "next/link";
import { AccountMenuPopover } from "@/components/account/account-menu-popover";
import { logoutAction } from "@/features/auth/actions";
import { can, getCurrentUser } from "@/services/server/session";

const itemClass = "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted";

/** Header account entry: "Sign in", or the signed-in shopper's own pages (and the admin for staff). */
export async function AccountMenu() {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <Link href="/login" className="rounded-md px-2 py-1.5 text-sm font-medium whitespace-nowrap text-primary outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
        Sign in
      </Link>
    );
  }
  const firstName = user.name.split(/\s+/)[0] || user.name;
  return (
    <AccountMenuPopover label={firstName}>
      <nav aria-label="Your account" className="grid">
        <Link href="/shopping-lists" className={itemClass}>
          Shopping lists
        </Link>
        <Link href="/favorites" className={itemClass}>
          Favourites
        </Link>
        <Link href="/price-alerts" className={itemClass}>
          Price alerts
        </Link>
        <Link href="/account" className={itemClass}>
          Account
        </Link>
        {can(user, "admin:access") ? (
          <Link href="/admin" className={itemClass}>
            Admin
          </Link>
        ) : null}
        <form action={logoutAction} className="border-t pt-1">
          <button type="submit" className={itemClass}>
            <LogOutIcon className="size-4" aria-hidden /> Sign out
          </button>
        </form>
      </nav>
    </AccountMenuPopover>
  );
}

export function AccountMenuSkeleton() {
  return <span className="inline-block h-8 w-16" aria-hidden />;
}
