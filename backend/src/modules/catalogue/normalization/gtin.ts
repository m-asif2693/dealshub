/**
 * Barcode (GTIN) validation and canonicalisation, following the GS1 General Specifications.
 *
 * Every accepted barcode is stored as a 14-digit GTIN so that the same trade item compares equal
 * however it was typed: UPC-A "036000291452", EAN-13 "0036000291452" and UPC-E forms all become
 * "00036000291452". Mirrored by scrapers/normalizers/gtin.py (contracts/normalization/vectors.json).
 */

export const BARCODE_FORMATS = ['EAN-8', 'UPC-E', 'UPC-A', 'EAN-13', 'GTIN-14'] as const;
export type BarcodeFormat = (typeof BARCODE_FORMATS)[number];

export type BarcodeProblem = 'empty' | 'not_digits' | 'length' | 'check_digit' | 'restricted';

export interface NormalizedBarcode {
  /** Digits as printed on the package (spaces and dashes removed). */
  code: string;
  format: BarcodeFormat;
  /** Canonical 14-digit GTIN used for uniqueness and matching. */
  gtin: string;
}

export type BarcodeResult = ({ ok: true } & NormalizedBarcode) | { ok: false; problem: BarcodeProblem; message: string };

const MESSAGES: Record<BarcodeProblem, string> = {
  empty: 'Enter a barcode',
  not_digits: 'A barcode contains digits only',
  length: 'Barcodes have 8, 12, 13 or 14 digits (UPC-E, UPC-A, EAN-13, GTIN-14)',
  check_digit: 'The last digit (check digit) does not match. Check the number for typos.',
  restricted:
    'This is an in-store, coupon or variable-weight code, not a product barcode. Enter the barcode printed on the packaging.',
};

/** GS1 check digit for the digits that precede it (weights 3,1,3,1... from the right). */
export function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const digit = body.charCodeAt(body.length - 1 - i) - 48;
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function hasValidCheckDigit(code: string): boolean {
  return gtinCheckDigit(code.slice(0, -1)) === Number(code.at(-1));
}

/**
 * Expands an 8-digit UPC-E code (number system 0 or 1) into its 12-digit UPC-A form, or returns
 * null when the code is not a valid UPC-E.
 */
export function expandUpcE(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const ns = code[0]!;
  const d = code.slice(1, 7);
  const check = code[7]!;
  const last = Number(d[5]);
  let body: string;
  if (last <= 2) body = `${d[0]}${d[1]}${d[5]}0000${d[2]}${d[3]}${d[4]}`;
  else if (last === 3) body = `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`;
  else if (last === 4) body = `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`;
  else body = `${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}0000${d[5]}`;
  const upcA = `${ns}${body}${check}`;
  return hasValidCheckDigit(upcA) ? upcA : null;
}

/**
 * Restricted-circulation numbers are assigned inside a store or company (random-weight deli
 * labels with the price embedded, loyalty cards, coupons) and never identify a product.
 * GS1 prefixes (13-digit form): 02, 04, 05, 20-29 (in-store/RCN), 98-99 (coupons).
 */
function isRestricted(gtin14: string): boolean {
  const gtin13 = gtin14.slice(1);
  if (gtin14[0] === '9') return true; // GTIN-14 indicator 9: variable measure
  if (/^0(?:2|4|5)/.test(gtin13)) return true;
  if (/^2/.test(gtin13)) return true;
  if (/^9[89]/.test(gtin13)) return true;
  if (/^0{6}[02]/.test(gtin14)) return true; // RCN-8
  return false;
}

/**
 * Validates and canonicalises a barcode typed by a person or read by a collector.
 * 8-digit codes starting with 0 or 1 are read as UPC-E (the North American short form) when they
 * expand to a valid UPC-A; EAN-8 codes with those prefixes are restricted-circulation numbers.
 */
export function normalizeBarcode(input: string): BarcodeResult {
  const trimmed = input.trim();
  const fail = (problem: BarcodeProblem): BarcodeResult => ({ ok: false, problem, message: MESSAGES[problem] });
  if (trimmed === '') return fail('empty');
  if (!/^[\d\s-]+$/.test(trimmed)) return fail('not_digits');
  const code = trimmed.replace(/[\s-]/g, '');

  let format: BarcodeFormat;
  let gtin: string;
  if (code.length === 8) {
    const upcA = expandUpcE(code);
    if (upcA) {
      format = 'UPC-E';
      gtin = `00${upcA}`;
    } else {
      if (!hasValidCheckDigit(code)) return fail('check_digit');
      format = 'EAN-8';
      gtin = `000000${code}`;
    }
  } else if (code.length === 12 || code.length === 13 || code.length === 14) {
    if (!hasValidCheckDigit(code)) return fail('check_digit');
    format = code.length === 12 ? 'UPC-A' : code.length === 13 ? 'EAN-13' : 'GTIN-14';
    gtin = code.padStart(14, '0');
  } else {
    return fail('length');
  }

  if (isRestricted(gtin)) return fail('restricted');
  return { ok: true, code, format, gtin };
}

/** Recognises input that is probably a barcode (search boxes): 8 to 14 digits with optional separators. */
export function looksLikeBarcode(input: string): boolean {
  const digits = input.replace(/[\s-]/g, '');
  return /^\d{8,14}$/.test(digits);
}
