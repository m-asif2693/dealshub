/**
 * @jest-environment node
 */
import { apiPathToField, formErrorFromApi } from "@/features/admin/form-state";
import { ApiError } from "@/lib/api/http";
import { clientIpFromForwardedFor, visitorHeaders } from "@/lib/auth/client-ip";
import { loginPath, safeNextPath } from "@/lib/auth/redirects";
import {
  clearSessionCookies,
  isSecureSite,
  needsRefresh,
  readTokenExpiry,
  sessionCookieNames,
  writeSessionCookies,
} from "@/lib/auth/session-cookies";
import { formatBytes, formatClockTime, formatDateTime } from "@/lib/format";
import { slugify } from "@/lib/slug";

function fakeJwt(payload: Record<string, unknown>): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.signature`;
}

describe("session cookies", () => {
  it("use __Host- names and Secure only on https sites", () => {
    expect(isSecureSite("https://www.dealshub.example")).toBe(true);
    expect(isSecureSite("http://localhost:3000")).toBe(false);
    expect(sessionCookieNames(true)).toEqual({ access: "__Host-dh_at", refresh: "__Host-dh_rt" });
    expect(sessionCookieNames(false)).toEqual({ access: "dh_at", refresh: "dh_rt" });
  });

  it("writes httpOnly cookies that expire with their tokens, and keeps the refresh cookie when none is returned", () => {
    const set = jest.fn();
    writeSessionCookies(
      { set },
      {
        accessToken: "access",
        accessTokenExpiresAt: "2026-11-25T12:15:00.000Z",
        refreshToken: null,
        refreshTokenExpiresAt: "2026-12-25T12:00:00.000Z",
      },
      true,
    );
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith("__Host-dh_at", "access", {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date("2026-11-25T12:15:00.000Z"),
    });
  });

  it("clears both cookies with matching attributes", () => {
    const set = jest.fn();
    clearSessionCookies({ set }, false);
    expect(set.mock.calls.map(([name, value, options]) => [name, value, options.maxAge, options.path])).toEqual([
      ["dh_at", "", 0, "/"],
      ["dh_rt", "", 0, "/"],
    ]);
  });

  it("reads JWT expiry without verifying and decides when to refresh", () => {
    const now = Date.UTC(2026, 10, 25, 12, 0, 0);
    const fresh = fakeJwt({ exp: now / 1000 + 600 });
    const expiring = fakeJwt({ exp: now / 1000 + 30 });
    expect(readTokenExpiry(fresh)).toBe(now + 600_000);
    expect(readTokenExpiry("not-a-token")).toBeNull();
    expect(readTokenExpiry(fakeJwt({ sub: "x" }))).toBeNull();
    expect(needsRefresh(fresh, now)).toBe(false);
    expect(needsRefresh(expiring, now)).toBe(true);
    expect(needsRefresh(undefined, now)).toBe(true);
  });
});

describe("safeNextPath", () => {
  it.each([
    ["/admin/stores?status=all", "/admin/stores?status=all"],
    ["/admin", "/admin"],
  ])("keeps the same-site path %p", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it.each(["https://evil.example/", "//evil.example", "/\\evil.example", "/\tadmin", "javascript:alert(1)", "", 42, undefined])(
    "falls back for %p",
    (input) => {
      expect(safeNextPath(input)).toBe("/admin");
    },
  );

  it("builds login links that carry the destination", () => {
    expect(loginPath("/admin/stores")).toBe("/login?next=%2Fadmin%2Fstores");
    expect(loginPath("/admin")).toBe("/login");
  });
});

describe("visitor IP", () => {
  it("takes the address appended by the trusted proxies, never a client-supplied one", () => {
    expect(clientIpFromForwardedFor("203.0.113.9", 1)).toBe("203.0.113.9");
    expect(clientIpFromForwardedFor("6.6.6.6, 203.0.113.9", 1)).toBe("203.0.113.9");
    expect(clientIpFromForwardedFor("6.6.6.6, 203.0.113.9, 10.0.0.2", 2)).toBe("203.0.113.9");
    expect(clientIpFromForwardedFor("::1", 0)).toBe("::1");
    expect(clientIpFromForwardedFor("not-an-ip", 1)).toBeNull();
    expect(clientIpFromForwardedFor(null, 1)).toBeNull();
  });

  it("forwards the IP and user agent to the API", () => {
    const headers = new Headers({ "x-forwarded-for": "198.51.100.7", "user-agent": "Mozilla/5.0" });
    expect(visitorHeaders(headers, 1)).toEqual({ "x-dealshub-client-ip": "198.51.100.7", "user-agent": "Mozilla/5.0" });
    expect(visitorHeaders(new Headers(), 1)).toEqual({});
  });
});

describe("form errors", () => {
  const map = { "address.postalCode": "postalCode", coordinates: "coordinates", "coordinates.latitude": "latitude" };

  it("maps API paths to form fields (longest prefix wins)", () => {
    expect(apiPathToField("body.address.postalCode", map)).toBe("postalCode");
    expect(apiPathToField("body.coordinates.latitude", map)).toBe("latitude");
    expect(apiPathToField("body.coordinates", map)).toBe("coordinates");
    expect(apiPathToField("body.hours.periods.0.opens", map)).toBe("hours");
    expect(apiPathToField("body.name")).toBe("name");
    expect(apiPathToField(undefined)).toBeNull();
  });

  it("turns API failures into form states", () => {
    const validation = new ApiError(400, "VALIDATION_ERROR", "Request validation failed", [
      { path: "body.address.postalCode", message: "K1A 0B1 is not a postal code in Toronto" },
      { path: "body.address.postalCode", message: "second message is ignored" },
    ]);
    expect(formErrorFromApi(validation, map)).toEqual({
      status: "error",
      message: "Please correct the highlighted fields.",
      fieldErrors: { postalCode: "K1A 0B1 is not a postal code in Toronto" },
    });
    expect(formErrorFromApi(new ApiError(409, "CONFLICT", "Restore the store first."))).toEqual({
      status: "error",
      message: "Restore the store first.",
    });
    expect(formErrorFromApi(new ApiError(401, "INVALID_SESSION", "x")).message).toMatch(/session has expired/);
    expect(formErrorFromApi(new ApiError(403, "FORBIDDEN", "x")).message).toMatch(/permission/);
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    expect(formErrorFromApi(new Error("boom")).message).toBe("Something went wrong. Please try again.");
  });
});

describe("display helpers", () => {
  it("formats admin timestamps with the time zone", () => {
    expect(formatDateTime("2026-11-25T15:30:00.000Z")).toMatch(/^Nov\.? 25, 2026, 10:30\s?a\.m\. EST$/);
    expect(formatDateTime("2026-07-01T15:30:00.000Z")).toMatch(/11:30\s?a\.m\. EDT$/);
  });

  it("formats store-local clock times and sizes", () => {
    expect(formatClockTime("08:00")).toMatch(/^8:00\s?a\.m\.$/);
    expect(formatClockTime("21:30")).toMatch(/^9:30\s?p\.m\.$/);
    expect(formatClockTime("24:00")).toBe("midnight");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(20_480)).toBe("20 KB");
  });

  it("previews slugs exactly like the API", () => {
    expect(slugify("Fresh & Co's Market")).toBe("fresh-and-co-s-market");
    expect(slugify("  Épicerie Québec  ")).toBe("epicerie-quebec");
  });
});
