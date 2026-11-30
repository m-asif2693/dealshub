/**
 * The user's chosen location, remembered in an httpOnly cookie so returning visitors land on
 * their city. Values are strictly validated on read because they are used to build redirect
 * URLs (no open redirects, no path injection). Once accounts exist (Phase 7) the choice is
 * also saved to the user's profile.
 */

export const LOCATION_COOKIE = "dh_location";
export const LOCATION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

const COUNTRY_PATTERN = /^[a-z]{2}$/;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 120;
/** Postal/ZIP codes are stored compact and uppercase, e.g. "M5V2T6" or "10001-1234". */
const STORED_POSTAL_CODE_PATTERN = /^[A-Z0-9-]{3,10}$/;

export interface SavedLocation {
  country: string;
  region: string;
  city: string;
  postalCode: string | null;
}

export function isValidLocationSlugs(country: string, region: string, city: string): boolean {
  return (
    COUNTRY_PATTERN.test(country) &&
    region.length <= MAX_SLUG_LENGTH &&
    city.length <= MAX_SLUG_LENGTH &&
    SLUG_PATTERN.test(region) &&
    SLUG_PATTERN.test(city)
  );
}

export function compactPostalCode(postalCode: string): string {
  return postalCode.replace(/\s+/g, "").toUpperCase();
}

export function serializeLocationCookie(location: SavedLocation): string {
  if (!isValidLocationSlugs(location.country, location.region, location.city)) {
    throw new Error("Refusing to store an invalid location");
  }
  const postalCode = location.postalCode ? compactPostalCode(location.postalCode) : "";
  if (postalCode && !STORED_POSTAL_CODE_PATTERN.test(postalCode)) {
    throw new Error("Refusing to store an invalid postal code");
  }
  return [location.country, location.region, location.city, postalCode].join("|");
}

/** Returns the saved location, or null for a missing, malformed or tampered cookie. */
export function parseLocationCookie(raw: string | undefined | null): SavedLocation | null {
  if (!raw || raw.length > 300) return null;
  const parts = raw.split("|");
  if (parts.length < 3 || parts.length > 4) return null;
  const [country = "", region = "", city = "", postalCode = ""] = parts;
  if (!isValidLocationSlugs(country, region, city)) return null;
  if (postalCode && !STORED_POSTAL_CODE_PATTERN.test(postalCode)) return null;
  return { country, region, city, postalCode: postalCode || null };
}

export function buildCityPath(location: Pick<SavedLocation, "country" | "region" | "city">): string {
  return `/${location.country}/${location.region}/${location.city}`;
}
