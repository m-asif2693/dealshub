import { formatAttributes, parseAttributes, parseBarcodes } from "@/features/admin/catalogue-form";
import { duplicateCandidates } from "@/features/admin/form-state";
import { ApiError } from "@/lib/api/http";

describe("product form parsing", () => {
  it("splits barcodes on lines, commas and semicolons but keeps spaces inside a barcode", () => {
    expect(parseBarcodes("0 36000 29145 2\n4006381333931, 96385074;\n\n")).toEqual(["0 36000 29145 2", "4006381333931", "96385074"]);
    expect(parseBarcodes("   ")).toEqual([]);
  });

  it("reads attributes written as name: value lines", () => {
    expect(parseAttributes("fat: 2%\n\nMilk type : partly skimmed\nratio: 1:2")).toEqual({
      ok: true,
      attributes: { fat: "2%", "Milk type": "partly skimmed", ratio: "1:2" },
    });
    expect(parseAttributes("")).toEqual({ ok: true, attributes: {} });
  });

  it("explains malformed attribute lines", () => {
    expect(parseAttributes("fat 2%")).toEqual({ ok: false, error: 'Line 1: write each attribute as "name: value", e.g. "fat: 2%".' });
    expect(parseAttributes("fat:\n")).toMatchObject({ ok: false });
    expect(parseAttributes("fat: 2%\nfat: 1%")).toEqual({ ok: false, error: 'Line 2: "fat" appears twice.' });
  });

  it("writes stored attributes back as sorted lines", () => {
    expect(formatAttributes({ milk_type: "partly skimmed", fat: "2%" })).toBe("fat: 2%\nmilk_type: partly skimmed");
  });
});

describe("duplicateCandidates", () => {
  it("returns the candidates of a POSSIBLE_DUPLICATE error only", () => {
    const candidates = [{ product: { id: "p1" } }];
    const duplicate = new ApiError(409, "POSSIBLE_DUPLICATE", "Looks like an existing product", [], undefined, { candidates });
    expect(duplicateCandidates(duplicate)).toEqual(candidates);
    expect(duplicateCandidates(new ApiError(409, "CONFLICT", "Conflict"))).toBeNull();
    expect(duplicateCandidates(new Error("boom"))).toBeNull();
  });
});
