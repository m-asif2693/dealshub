import { type NextRequest, NextResponse } from "next/server";
import { flowCookieOptions, GOOGLE_FLOW_COOKIE, newGoogleFlow, serializeFlow } from "@/features/auth/google-flow";
import { visitorHeaders } from "@/lib/auth/client-ip";
import { safeNextPath } from "@/lib/auth/redirects";
import { serverEnv } from "@/lib/server-env";
import { apiRequest } from "@/services/server/api-client";

/** GET /auth/google?next= - starts "Continue with Google" (the API builds Google's URL). */
export async function GET(request: NextRequest) {
  const nextParam = request.nextUrl.searchParams.get("next");
  const next = nextParam ? safeNextPath(nextParam, "") || null : null;
  const flow = newGoogleFlow(next);
  try {
    const { data } = await apiRequest<{ url: string }>("/auth/google/authorization", {
      method: "POST",
      json: { state: flow.state, nonce: flow.nonce, codeChallenge: flow.challenge },
      visitor: visitorHeaders(request.headers, serverEnv.CLIENT_IP_PROXY_HOPS),
    });
    const url = new URL(data.url);
    if (url.origin !== "https://accounts.google.com") throw new Error("Unexpected Google URL");
    const response = NextResponse.redirect(url);
    response.cookies.set(GOOGLE_FLOW_COOKIE, serializeFlow(flow), flowCookieOptions());
    return response;
  } catch {
    return NextResponse.redirect(new URL("/login?google=unavailable", request.url));
  }
}
