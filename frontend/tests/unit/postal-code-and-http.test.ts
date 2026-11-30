import { validatePostalCode } from "@/features/location/postal-code";
import { ApiError, parseApiResponse } from "@/lib/api/http";

describe("validatePostalCode", () => {
  it("normalises Canadian postal codes", () => {
    expect(validatePostalCode("CA_POSTAL_CODE", "m5v2t6")).toEqual({ valid: true, normalized: "M5V 2T6" });
    expect(validatePostalCode("CA_POSTAL_CODE", "D5V 2T6").valid).toBe(false);
  });

  it("normalises US ZIP codes", () => {
    expect(validatePostalCode("US_ZIP_CODE", "10001")).toEqual({ valid: true, normalized: "10001" });
    expect(validatePostalCode("US_ZIP_CODE", "100011234")).toEqual({ valid: true, normalized: "10001-1234" });
    expect(validatePostalCode("US_ZIP_CODE", "M5V 2T6").valid).toBe(false);
  });
});

function jsonResponse(status: number, body: unknown): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
}

describe("parseApiResponse", () => {
  it("returns data from a success envelope", async () => {
    await expect(parseApiResponse(jsonResponse(200, { success: true, data: [1, 2] }))).resolves.toEqual([1, 2]);
  });

  it("throws an ApiError carrying the API's error code", async () => {
    const error = await parseApiResponse(
      jsonResponse(404, {
        success: false,
        error: { code: "LOCATION_NOT_FOUND", message: "Not available", details: [{ path: "city", message: "x" }], requestId: "r1" },
      }),
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: "LOCATION_NOT_FOUND", requestId: "r1" });
  });

  it("handles non-JSON responses", async () => {
    const response = { ok: false, status: 502, json: async () => Promise.reject(new SyntaxError("bad")) } as unknown as Response;
    await expect(parseApiResponse(response)).rejects.toMatchObject({ code: "UNEXPECTED_RESPONSE", status: 502 });
  });
});
