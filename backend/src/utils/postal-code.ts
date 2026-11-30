/**
 * Country-specific postal code validation and normalisation.
 *
 * Formats are implemented in code (not stored as regexes in the database) so they are
 * reviewed, tested and safe from catastrophic-backtracking patterns. A country document
 * references its format through `postalCodeFormat`.
 */

export const POSTAL_CODE_FORMATS = ['CA_POSTAL_CODE', 'US_ZIP_CODE'] as const;
export type PostalCodeFormat = (typeof POSTAL_CODE_FORMATS)[number];

/**
 * Canada Post format "A1A 1A1".
 * First letter excludes D, F, I, O, Q, U, W, Z; letters in positions 3 and 5 exclude D, F, I, O, Q, U.
 */
const CA_POSTAL_CODE = /^([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z])(\d[ABCEGHJ-NPRSTV-Z]\d)$/;

/** USPS ZIP ("12345") or ZIP+4 ("12345-6789"). */
const US_ZIP_CODE = /^(\d{5})(\d{4})?$/;

export type PostalCodeResult =
  | { valid: true; normalized: string }
  | { valid: false; reason: string };

export function normalizePostalCode(format: PostalCodeFormat, input: string): PostalCodeResult {
  const compact = input.toUpperCase().replace(/[\s-]/g, '');
  switch (format) {
    case 'CA_POSTAL_CODE': {
      const match = CA_POSTAL_CODE.exec(compact);
      if (!match) return { valid: false, reason: 'Enter a valid Canadian postal code, e.g. M5V 2T6' };
      return { valid: true, normalized: `${match[1]} ${match[2]}` };
    }
    case 'US_ZIP_CODE': {
      const match = US_ZIP_CODE.exec(compact);
      if (!match) return { valid: false, reason: 'Enter a valid ZIP code, e.g. 10001 or 10001-1234' };
      return { valid: true, normalized: match[2] ? `${match[1]}-${match[2]}` : match[1]! };
    }
    default: {
      const exhaustive: never = format;
      return { valid: false, reason: `Unsupported postal code format ${String(exhaustive)}` };
    }
  }
}

/**
 * True when a normalised postal code falls inside a city's configured prefixes
 * (e.g. Toronto FSAs all start with "M"). An empty prefix list means "not restricted".
 */
export function postalCodeMatchesPrefixes(normalized: string, prefixes: readonly string[]): boolean {
  if (prefixes.length === 0) return true;
  const compact = normalized.replace(/[\s-]/g, '').toUpperCase();
  return prefixes.some((prefix) => compact.startsWith(prefix.replace(/[\s-]/g, '').toUpperCase()));
}
