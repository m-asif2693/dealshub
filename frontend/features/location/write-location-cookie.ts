import "server-only";
import type { cookies } from "next/headers";
import { compactPostalCode, LOCATION_COOKIE, LOCATION_COOKIE_MAX_AGE_SECONDS, serializeLocationCookie } from "./location-cookie";

type CookieStore = Awaited<ReturnType<typeof cookies>>;

/** Remembers the visitor's city on this browser (the same cookie the location picker writes). */
export function writeLocationCookie(store: CookieStore, location: { country: string; region: string; city: string; postalCode: string | null }): void {
  store.set(
    LOCATION_COOKIE,
    serializeLocationCookie({ ...location, postalCode: location.postalCode ? compactPostalCode(location.postalCode) : null }),
    { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: LOCATION_COOKIE_MAX_AGE_SECONDS },
  );
}

/** "ca/ontario/toronto" (a city choice in account forms) -> slugs, or null. */
export function parseCityChoice(value: FormDataEntryValue | null): { country: string; region: string; city: string } | null {
  if (typeof value !== "string") return null;
  const match = /^([a-z]{2})\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(value.trim());
  return match ? { country: match[1]!, region: match[2]!, city: match[3]! } : null;
}
