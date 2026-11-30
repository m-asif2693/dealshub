import { type NextRequest, NextResponse } from "next/server";
import { refreshSession } from "@/features/auth/proxy-session";
import { categoryExists, resolveProductSlug } from "@/features/catalogue/catalogue-lookup";
import { getAvailableCityPaths } from "@/features/location/available-city-paths";
import {
  buildCityPath,
  isValidLocationSlugs,
  LOCATION_COOKIE,
  parseLocationCookie,
} from "@/features/location/location-cookie";
import { storeExists } from "@/features/stores/store-exists";
import { visitorHeaders } from "@/lib/auth/client-ip";
import { loginPath } from "@/lib/auth/redirects";
import { clearSessionCookies, needsRefresh, sessionCookieNames, writeSessionCookies } from "@/lib/auth/session-cookies";

/** A path no route handles, so Next renders the global not-found page with a 404 status. */
const NOT_FOUND_PATH = "/_location-not-found";
const CITY_PATH = /^\/([^/]+)\/([^/]+)\/([^/]+)(?:\/|$)/;
const STORE_PATH = /^\/[^/]+\/[^/]+\/[^/]+\/stores\/([^/]+)\/?$/;
const CATEGORY_PATH = /^\/[^/]+\/[^/]+\/[^/]+\/categories\/([^/]+)\/?$/;
const PRODUCT_PATH = /^\/[^/]+\/[^/]+\/[^/]+\/products\/([^/]+)\/?$/;

function proxyHops(): number {
  const hops = Number(process.env.CLIENT_IP_PROXY_HOPS ?? 1);
  return Number.isInteger(hops) && hops >= 0 ? hops : 1;
}

function redirectToLogin(request: NextRequest): NextResponse {
  return NextResponse.redirect(new URL(loginPath(`${request.nextUrl.pathname}${request.nextUrl.search}`), request.url));
}

/** Pages of a signed-in user: the admin area and the shopper's own pages. */
const ACCOUNT_PATH = /^\/(admin|account|favorites|price-alerts|shopping-lists)(\/|$)/;

/**
 * Renews an expiring access token with the refresh token before rendering. On protected pages
 * (admin and the shopper's own pages) visitors without a session go to the sign-in page; public
 * pages just render signed out. Authorisation itself happens in the API.
 */
async function handleSession(request: NextRequest, protectedPage: boolean, next: () => NextResponse | Promise<NextResponse>): Promise<NextResponse> {
  const names = sessionCookieNames();
  const accessToken = request.cookies.get(names.access)?.value;
  if (!needsRefresh(accessToken)) return next();

  const refreshToken = request.cookies.get(names.refresh)?.value;
  if (!refreshToken) return protectedPage ? redirectToLogin(request) : next();

  const outcome = await refreshSession(refreshToken, visitorHeaders(request.headers, proxyHops()));
  if (outcome.status === "ok") {
    // Give the page being rendered the new tokens, and send them to the browser.
    request.cookies.set(names.access, outcome.session.accessToken);
    if (outcome.session.refreshToken) request.cookies.set(names.refresh, outcome.session.refreshToken);
    const response = await next();
    writeSessionCookies(response.cookies, outcome.session);
    return response;
  }
  if (outcome.status === "invalid") {
    const response = protectedPage ? redirectToLogin(request) : await next();
    clearSessionCookies(response.cookies);
    return response;
  }
  return next();
}

/** Passes the (possibly renewed) cookies on to the page being rendered. */
function continueWith(request: NextRequest): NextResponse {
  return NextResponse.next({ request: { headers: request.headers } });
}

/**
 * Runs before rendering:
 *  1. "/"  - returning visitors who already chose a location go straight to their city.
 *            The cookie is strictly validated, so the redirect target is always local.
 *  2. "/admin/...", "/account", "/favorites", "/price-alerts", "/shopping-lists/..." - session
 *            renewal and sign-in redirect (see handleSession).
 *  3. "/:country/:region/:city/..." - unknown or disabled locations, and unknown stores,
 *            categories and products, get a real HTTP 404 (a streamed page can only send
 *            200 + noindex). A merged product's URL redirects (308) to the product kept.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/") {
    const saved = parseLocationCookie(request.cookies.get(LOCATION_COOKIE)?.value);
    return saved ? NextResponse.redirect(new URL(buildCityPath(saved), request.url)) : NextResponse.next();
  }

  if (ACCOUNT_PATH.test(pathname)) {
    return handleSession(request, true, () => continueWith(request));
  }

  // City pages: renew the session too, so the header shows a signed-in shopper correctly.
  return handleSession(request, false, () => handleCityPage(request));
}

async function handleCityPage(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const match = CITY_PATH.exec(pathname);
  if (match) {
    const [, country = "", region = "", city = ""] = match;
    if (!isValidLocationSlugs(country, region, city)) {
      return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
    }
    const available = await getAvailableCityPaths();
    if (available && !available.has(buildCityPath({ country, region, city }))) {
      return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
    }
    const storeSlug = STORE_PATH.exec(pathname)?.[1];
    if (storeSlug && (await storeExists(country, region, city, storeSlug)) === false) {
      return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
    }
    const categorySlug = CATEGORY_PATH.exec(pathname)?.[1];
    if (categorySlug && (await categoryExists(country, region, city, categorySlug)) === false) {
      return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
    }
    const productSlug = PRODUCT_PATH.exec(pathname)?.[1];
    if (productSlug) {
      const target = await resolveProductSlug(country, region, city, productSlug);
      if (target?.status === "missing") return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url));
      if (target?.status === "found" && target.slug !== productSlug) {
        const destination = new URL(`/${country}/${region}/${city}/products/${target.slug}`, request.url);
        return NextResponse.redirect(destination, 308);
      }
    }
  }

  return continueWith(request);
}

export const config = {
  // The country segment is always two lowercase letters, which keeps /api, /_next and
  // static files out of the proxy.
  matcher: [
    "/",
    "/admin",
    "/admin/:path*",
    "/account",
    "/favorites",
    "/price-alerts",
    "/shopping-lists",
    "/shopping-lists/:path*",
    "/:country([a-z]{2})/:region/:city/:path*",
  ],
};
