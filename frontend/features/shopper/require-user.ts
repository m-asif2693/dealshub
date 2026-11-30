import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LOCATION_COOKIE, parseLocationCookie } from "@/features/location/location-cookie";
import { loginPath } from "@/lib/auth/redirects";
import { getCurrentUser } from "@/services/server/session";
import type { CurrentUser } from "@/types/auth";

/** The signed-in user, or a redirect to the sign-in page that comes back here. */
export async function requireUser(path: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(loginPath(path));
  return user;
}

/** The city a shopper's pages use: their saved city, else the one chosen on this browser. */
export async function shopperCity(user: CurrentUser): Promise<{ country: string; region: string; city: string; name: string | null } | null> {
  if (user.location) return { country: user.location.country.slug, region: user.location.region.slug, city: user.location.city.slug, name: user.location.city.name };
  const saved = parseLocationCookie((await cookies()).get(LOCATION_COOKIE)?.value);
  return saved ? { country: saved.country, region: saved.region, city: saved.city, name: null } : null;
}
