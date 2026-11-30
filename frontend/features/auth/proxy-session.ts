import { ApiError, parseApiResponse } from "@/lib/api/http";
import type { SessionTokens } from "@/lib/auth/session-cookies";

/**
 * Session refresh for proxy.ts. Proxy is the one place that runs before rendering AND can set
 * cookies, so an expiring access token is renewed there and the new cookies are passed both to
 * the browser and to the page being rendered.
 */
export type RefreshOutcome =
  | { status: "ok"; session: SessionTokens }
  /** The refresh token is invalid, expired, revoked or reused: the user must sign in again. */
  | { status: "invalid" }
  /** The API could not be reached; keep the cookies and let the page handle it. */
  | { status: "unavailable" };

const TIMEOUT_MS = 5_000;

export async function refreshSession(refreshToken: string, visitor: Record<string, string>): Promise<RefreshOutcome> {
  const base = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
  const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json", ...visitor };
  if (process.env.INTERNAL_API_KEY) headers["x-internal-api-key"] = process.env.INTERNAL_API_KEY;
  try {
    const response = await fetch(new URL("/api/v1/auth/refresh", base), {
      method: "POST",
      headers,
      body: JSON.stringify({ refreshToken }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const { session } = await parseApiResponse<{ session: SessionTokens }>(response);
    return { status: "ok", session };
  } catch (error) {
    if (error instanceof ApiError && [400, 401, 403].includes(error.status)) return { status: "invalid" };
    return { status: "unavailable" };
  }
}
