/**
 * Parsing for the product form's free-text fields. The API validates everything again; these
 * helpers only turn what an admin typed into the request shape and catch obvious slips early.
 */

/** Barcodes separated by new lines, commas or semicolons (spaces inside a barcode are kept). */
export function parseBarcodes(text: string): string[] {
  return text
    .split(/[\n,;]+/)
    .map((value) => value.trim())
    .filter(Boolean);
}

export type ParsedAttributes = { ok: true; attributes: Record<string, string> } | { ok: false; error: string };

/** One attribute per line, "name: value" (e.g. "fat: 2%"). Blank lines are ignored. */
export function parseAttributes(text: string): ParsedAttributes {
  const attributes: Record<string, string> = {};
  const lines = text.split("\n");
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator <= 0 || separator === line.length - 1) {
      return { ok: false, error: `Line ${index + 1}: write each attribute as "name: value", e.g. "fat: 2%".` };
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (!key || !value) return { ok: false, error: `Line ${index + 1}: write each attribute as "name: value", e.g. "fat: 2%".` };
    if (key in attributes) return { ok: false, error: `Line ${index + 1}: "${key}" appears twice.` };
    attributes[key] = value;
  }
  return { ok: true, attributes };
}

/** The textarea form of stored attributes ({ fat: "2%" } -> "fat: 2%"). */
export function formatAttributes(attributes: Record<string, string>): string {
  return Object.entries(attributes)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");
}
