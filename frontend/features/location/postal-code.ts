import type { PostalCodeFormat } from "@/types/location";

/**
 * Client-side postal/ZIP code check for instant feedback. The API re-validates every code
 * (backend/src/utils/postal-code.ts is authoritative) and also checks that it belongs to the
 * selected city.
 */

const CA_POSTAL_CODE = /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])(\d[ABCEGHJ-NPRSTV-Z]\d)$/;
const US_ZIP_CODE = /^(\d{5})(\d{4})?$/;

export type PostalCodeCheck = { valid: true; normalized: string } | { valid: false; reason: string };

export function validatePostalCode(format: PostalCodeFormat, input: string): PostalCodeCheck {
  const compact = input.toUpperCase().replace(/[\s-]/g, "");
  if (format === "CA_POSTAL_CODE") {
    const match = CA_POSTAL_CODE.exec(compact);
    return match
      ? { valid: true, normalized: `${match[1]} ${match[2]}` }
      : { valid: false, reason: "Enter a valid Canadian postal code, e.g. M5V 2T6" };
  }
  const match = US_ZIP_CODE.exec(compact);
  return match
    ? { valid: true, normalized: match[2] ? `${match[1]}-${match[2]}` : (match[1] as string) }
    : { valid: false, reason: "Enter a valid ZIP code, e.g. 10001 or 10001-1234" };
}
