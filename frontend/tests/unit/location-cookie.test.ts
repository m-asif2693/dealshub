import {
  buildCityPath,
  isValidLocationSlugs,
  parseLocationCookie,
  serializeLocationCookie,
} from "@/features/location/location-cookie";

describe("location cookie", () => {
  it("round-trips a saved location", () => {
    const value = serializeLocationCookie({ country: "ca", region: "ontario", city: "toronto", postalCode: "M5V 2T6" });
    expect(value).toBe("ca|ontario|toronto|M5V2T6");
    expect(parseLocationCookie(value)).toEqual({ country: "ca", region: "ontario", city: "toronto", postalCode: "M5V2T6" });
  });

  it("supports locations without a postal code", () => {
    expect(parseLocationCookie(serializeLocationCookie({ country: "us", region: "new-york", city: "new-york-city", postalCode: null }))).toEqual({
      country: "us",
      region: "new-york",
      city: "new-york-city",
      postalCode: null,
    });
  });

  it.each([
    undefined,
    "",
    "ca|ontario",
    "ca|../admin|toronto",
    "CA|ontario|toronto",
    "ca|ontario|toronto|<script>",
    "https://evil.example|ontario|toronto",
    "ca|ontario|toronto|M5V2T6|extra",
    `ca|${"a".repeat(400)}|toronto`,
  ])("rejects a malformed or tampered value: %p", (raw) => {
    expect(parseLocationCookie(raw)).toBeNull();
  });

  it("refuses to serialise invalid data", () => {
    expect(() => serializeLocationCookie({ country: "ca", region: "On Tario", city: "toronto", postalCode: null })).toThrow();
  });

  it("builds local city paths only", () => {
    expect(buildCityPath({ country: "ca", region: "ontario", city: "toronto" })).toBe("/ca/ontario/toronto");
    expect(isValidLocationSlugs("ca", "ontario", "toronto")).toBe(true);
    expect(isValidLocationSlugs("can", "ontario", "toronto")).toBe(false);
  });
});
