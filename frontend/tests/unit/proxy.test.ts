/**
 * @jest-environment node
 */
import { NextRequest } from "next/server";
import { refreshSession } from "@/features/auth/proxy-session";
import { categoryExists, resolveProductSlug } from "@/features/catalogue/catalogue-lookup";
import { resetAvailableCityPathsCache } from "@/features/location/available-city-paths";
import { storeExists } from "@/features/stores/store-exists";
import { proxy } from "@/proxy";

function jwtExpiringIn(seconds: number): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256" })}.${encode({ exp: Math.floor(Date.now() / 1000) + seconds })}.sig`;
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const rotated = {
  accessToken: jwtExpiringIn(900),
  accessTokenExpiresAt: new Date(Date.now() + 900_000).toISOString(),
  refreshToken: "new-refresh-token-0123456789012345678901234",
  refreshTokenExpiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
};

const tree = [{ slug: "ca", regions: [{ slug: "ontario", cities: [{ slug: "toronto" }] }] }];

afterEach(() => {
  jest.restoreAllMocks();
  resetAvailableCityPathsCache();
});

describe("proxy: admin session", () => {
  it("sends visitors without a session to the sign-in page with a return path", async () => {
    const response = await proxy(new NextRequest("http://localhost:3000/admin/stores?status=all"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fadmin%2Fstores%3Fstatus%3Dall");
  });

  it("lets requests with a fresh access token through untouched", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    const request = new NextRequest("http://localhost:3000/admin", { headers: { cookie: `dh_at=${jwtExpiringIn(600)}` } });
    const response = await proxy(request);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("renews an expiring session and hands the new tokens to the page and the browser", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(200, { success: true, data: { session: rotated } }));
    const request = new NextRequest("http://localhost:3000/admin/retailers", {
      headers: { cookie: `dh_at=${jwtExpiringIn(10)}; dh_rt=old-refresh-token`, "x-forwarded-for": "203.0.113.5" },
    });
    const response = await proxy(request);

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(String(url)).toMatch(/\/api\/v1\/auth\/refresh$/);
    expect(JSON.parse(String(init?.body))).toEqual({ refreshToken: "old-refresh-token" });
    expect((init?.headers as Record<string, string>)["x-dealshub-client-ip"]).toBe("203.0.113.5");

    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.cookies.get("dh_at")?.value).toBe(rotated.accessToken);
    expect(response.cookies.get("dh_rt")?.value).toBe(rotated.refreshToken);
    expect(response.cookies.get("dh_at")?.httpOnly).toBe(true);
    // The page rendered for this request already sees the new access token.
    expect(response.headers.get("x-middleware-request-cookie")).toContain(`dh_at=${rotated.accessToken}`);
  });

  it("clears the cookies and asks to sign in again when the refresh token is rejected", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(401, { success: false, error: { code: "INVALID_SESSION", message: "Your session has ended." } }),
    );
    const request = new NextRequest("http://localhost:3000/admin", { headers: { cookie: "dh_rt=revoked" } });
    const response = await proxy(request);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/login");
    expect(response.cookies.get("dh_rt")?.value).toBe("");
  });
});

describe("proxy: shopper pages and public pages", () => {
  it("sends visitors without a session from their own pages to the sign-in page", async () => {
    for (const path of ["/account", "/favorites", "/price-alerts", "/shopping-lists/64b7f0c2a1b2c3d4e5f6a001/basket"]) {
      const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe(`http://localhost:3000/login?next=${encodeURIComponent(path)}`);
    }
  });

  it("renews a signed-in shopper's session on city pages, and leaves anonymous visitors alone", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).includes("/auth/refresh") ? jsonResponse(200, { success: true, data: { session: rotated } }) : jsonResponse(200, { success: true, data: tree }),
    );
    const signedIn = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/deals", { headers: { cookie: "dh_rt=old-refresh-token" } }));
    expect(signedIn.headers.get("x-middleware-next")).toBe("1");
    expect(signedIn.cookies.get("dh_at")?.value).toBe(rotated.accessToken);
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("/auth/refresh"))).toBe(true);

    fetchSpy.mockClear();
    const anonymous = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/deals"));
    expect(anonymous.headers.get("x-middleware-next")).toBe("1");
    expect(fetchSpy.mock.calls.some(([url]) => String(url).includes("/auth/refresh"))).toBe(false);
  });

  it("keeps rendering a public page signed out when the refresh token is rejected", async () => {
    jest.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).includes("/auth/refresh")
        ? jsonResponse(401, { success: false, error: { code: "INVALID_SESSION", message: "Your session has ended." } })
        : jsonResponse(200, { success: true, data: tree }),
    );
    const response = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto", { headers: { cookie: "dh_rt=revoked" } }));
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.cookies.get("dh_rt")?.value).toBe("");
  });
});

describe("proxy: locations and stores", () => {
  it("answers unknown store pages with a real 404 and lets known ones through", async () => {
    jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/locations/tree")) return jsonResponse(200, { success: true, data: tree });
      if (url.includes("/stores/known-store")) return jsonResponse(200, { success: true, data: {} });
      return jsonResponse(404, { success: false, error: { code: "NOT_FOUND", message: "Store not found" } });
    });

    const unknown = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/stores/missing-store"));
    expect(unknown.headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/_location-not-found");

    const known = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/stores/known-store"));
    expect(known.headers.get("x-middleware-next")).toBe("1");

    const listing = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/stores"));
    expect(listing.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("proxy: catalogue", () => {
  function catalogueApi() {
    return jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/locations/tree")) return jsonResponse(200, { success: true, data: tree });
      if (url.includes("/categories/dairy-and-eggs")) return jsonResponse(200, { success: true, data: { slug: "dairy-and-eggs" } });
      if (url.includes("/products/natrel-2-percent-milk-2-l")) return jsonResponse(200, { success: true, data: { slug: "natrel-2-percent-milk-2-l" } });
      // A duplicate that was merged: the API answers with the product kept.
      if (url.includes("/products/natrel-milk-2-percent")) return jsonResponse(200, { success: true, data: { slug: "natrel-2-percent-milk-2-l" } });
      return jsonResponse(404, { success: false, error: { code: "NOT_FOUND", message: "Not found" } });
    });
  }

  it("answers unknown categories and products with a real 404", async () => {
    catalogueApi();
    for (const path of ["/ca/ontario/toronto/categories/no-such-category", "/ca/ontario/toronto/products/no-such-product"]) {
      const response = await proxy(new NextRequest(`http://localhost:3000${path}`));
      expect(response.headers.get("x-middleware-rewrite")).toBe("http://localhost:3000/_location-not-found");
    }
    const known = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/categories/dairy-and-eggs"));
    expect(known.headers.get("x-middleware-next")).toBe("1");
    const product = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/products/natrel-2-percent-milk-2-l"));
    expect(product.headers.get("x-middleware-next")).toBe("1");
  });

  it("permanently redirects a merged product to the product kept", async () => {
    catalogueApi();
    const response = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/products/natrel-milk-2-percent"));
    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("http://localhost:3000/ca/ontario/toronto/products/natrel-2-percent-milk-2-l");
  });

  it("renders normally when the API cannot be reached", async () => {
    jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      if (String(input).includes("/locations/tree")) return jsonResponse(200, { success: true, data: tree });
      throw new TypeError("fetch failed");
    });
    const response = await proxy(new NextRequest("http://localhost:3000/ca/ontario/toronto/products/some-product"));
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("rejects malformed slugs without calling the API", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch");
    await expect(categoryExists("ca", "ontario", "toronto", "Bad Slug!")).resolves.toBe(false);
    await expect(resolveProductSlug("ca", "ontario", "toronto", "../etc")).resolves.toEqual({ status: "missing" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("refreshSession", () => {
  it("keeps the cookies when the API is unreachable", async () => {
    jest.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(refreshSession("token", {})).resolves.toEqual({ status: "unavailable" });
  });

  it("treats rate limiting as temporary", async () => {
    jest.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(429, { success: false, error: { code: "RATE_LIMITED", message: "x" } }));
    await expect(refreshSession("token", {})).resolves.toEqual({ status: "unavailable" });
  });
});

describe("storeExists", () => {
  it("rejects malformed slugs without calling the API and fails open on errors", async () => {
    const fetchSpy = jest.spyOn(globalThis, "fetch").mockResolvedValue(new Response("oops", { status: 503 }));
    await expect(storeExists("ca", "ontario", "toronto", "Bad Slug!")).resolves.toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(storeExists("ca", "ontario", "toronto", "some-store")).resolves.toBeNull();
  });
});
