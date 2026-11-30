/**
 * Sign-in session cookies on the web origin. Browsers never see the tokens' values from
 * JavaScript (httpOnly); only the Next.js server reads them and calls the API with
 * `Authorization: Bearer`. With an https SITE_URL the cookies are Secure and use the `__Host-`
 * prefix (bound to this exact host, path "/").
 *
 * Used by proxy.ts, Server Actions and Server Components, so it reads process.env directly.
 */

export interface SessionTokens {
  accessToken: string;
  accessTokenExpiresAt: string;
  /** null when the API kept the current refresh token (parallel refresh within its grace period). */
  refreshToken: string | null;
  refreshTokenExpiresAt: string;
}

export interface CookieWriter {
  set(name: string, value: string, options: CookieOptions): unknown;
}

export interface CookieOptions {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  expires?: Date;
  maxAge?: number;
}

export function isSecureSite(siteUrl = process.env.SITE_URL ?? "http://localhost:3000"): boolean {
  try {
    return new URL(siteUrl).protocol === "https:";
  } catch {
    return false;
  }
}

export function sessionCookieNames(secure = isSecureSite()): { access: string; refresh: string } {
  return secure ? { access: "__Host-dh_at", refresh: "__Host-dh_rt" } : { access: "dh_at", refresh: "dh_rt" };
}

function baseOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: "lax", path: "/" };
}

/** Stores a (possibly partial) set of tokens returned by the API's login/refresh endpoints. */
export function writeSessionCookies(cookies: CookieWriter, tokens: SessionTokens, secure = isSecureSite()): void {
  const names = sessionCookieNames(secure);
  cookies.set(names.access, tokens.accessToken, { ...baseOptions(secure), expires: new Date(tokens.accessTokenExpiresAt) });
  if (tokens.refreshToken) {
    cookies.set(names.refresh, tokens.refreshToken, { ...baseOptions(secure), expires: new Date(tokens.refreshTokenExpiresAt) });
  }
}

/** Expires both cookies (with the same attributes, so `__Host-` cookies are really removed). */
export function clearSessionCookies(cookies: CookieWriter, secure = isSecureSite()): void {
  const names = sessionCookieNames(secure);
  cookies.set(names.access, "", { ...baseOptions(secure), maxAge: 0 });
  cookies.set(names.refresh, "", { ...baseOptions(secure), maxAge: 0 });
}

/**
 * Milliseconds-since-epoch expiry of a JWT, read WITHOUT verifying it (the API verifies). Used
 * only to decide whether to refresh before calling the API. Returns null for malformed input.
 */
export function readTokenExpiry(token: string): number | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** True when the token is missing, malformed or expires within `marginMs`. */
export function needsRefresh(accessToken: string | undefined, now = Date.now(), marginMs = 60_000): boolean {
  if (!accessToken) return true;
  const expiry = readTokenExpiry(accessToken);
  return expiry === null || expiry - now <= marginMs;
}
