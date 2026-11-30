import { type NextRequest, NextResponse } from "next/server";
import { flowCookieOptions, GOOGLE_FLOW_COOKIE, parseFlow, sameState } from "@/features/auth/google-flow";
import { serializeLocationCookie, LOCATION_COOKIE, LOCATION_COOKIE_MAX_AGE_SECONDS } from "@/features/location/location-cookie";
import { ApiError } from "@/lib/api/http";
import { visitorHeaders } from "@/lib/auth/client-ip";
import { safeNextPath } from "@/lib/auth/redirects";
import { type SessionTokens, writeSessionCookies } from "@/lib/auth/session-cookies";
import { serverEnv } from "@/lib/server-env";
import { apiRequest } from "@/services/server/api-client";
import type { CurrentUser } from "@/types/auth";

/**
 * GET /auth/google/callback?code&state - Google sends the visitor back here. The state must match
 * the cookie set when the sign-in started; the API exchanges the code (it holds the secret).
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const flow = parseFlow(request.cookies.get(GOOGLE_FLOW_COOKIE)?.value);
  const fail = (reason: string) => {
    const response = NextResponse.redirect(new URL(`/login?google=${reason}`, request.url));
    response.cookies.set(GOOGLE_FLOW_COOKIE, "", { ...flowCookieOptions(), maxAge: 0 });
    return response;
  };
  if (params.get("error")) return fail("cancelled");
  const code = params.get("code");
  if (!flow || !code || !sameState(flow.state, params.get("state"))) return fail("expired");

  let result: { user: CurrentUser; session: SessionTokens; created: boolean };
  try {
    ({ data: result } = await apiRequest<{ user: CurrentUser; session: SessionTokens; created: boolean }>("/auth/google/callback", {
      method: "POST",
      json: { code, codeVerifier: flow.verifier, nonce: flow.nonce },
      visitor: visitorHeaders(request.headers, serverEnv.CLIENT_IP_PROXY_HOPS),
    }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return fail(error.code === "ACCOUNT_SUSPENDED" ? "suspended" : "staff");
    return fail("failed");
  }

  const location = result.user.location;
  // New accounts without a city choose one on their account page first.
  const fallback = location ? location.path : "/account?setup=1";
  const destination = flow.next ? safeNextPath(flow.next, fallback) : fallback;
  const response = NextResponse.redirect(new URL(destination.startsWith("/admin") ? fallback : destination, request.url));
  response.cookies.set(GOOGLE_FLOW_COOKIE, "", { ...flowCookieOptions(), maxAge: 0 });
  writeSessionCookies(response.cookies, result.session);
  if (location) {
    response.cookies.set(
      LOCATION_COOKIE,
      serializeLocationCookie({ country: location.country.slug, region: location.region.slug, city: location.city.slug, postalCode: location.postalCode }),
      { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: LOCATION_COOKIE_MAX_AGE_SECONDS },
    );
  }
  return response;
}
