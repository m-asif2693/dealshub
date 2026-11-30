import Decimal from 'decimal.js';

/**
 * Decimal-safe money handling.
 *
 * Rules (see docs/ARCHITECTURE.md "Money"):
 * - Amounts are stored as INTEGER minor units (e.g. cents) together with an ISO 4217 code.
 *   `$3.99 CAD` is `{ amountMinor: 399, currencyCode: 'CAD' }`.
 * - Parsing and arithmetic go through decimal.js, never through binary floats.
 * - Amounts in different currencies are never compared or combined.
 */

export const CURRENCIES = {
  CAD: { code: 'CAD', name: 'Canadian dollar', symbol: '$', minorUnits: 2 },
  USD: { code: 'USD', name: 'US dollar', symbol: '$', minorUnits: 2 },
} as const;

export type CurrencyCode = keyof typeof CURRENCIES;

export const SUPPORTED_CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

export interface Money {
  amountMinor: number;
  currencyCode: CurrencyCode;
}

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

export function isSupportedCurrency(code: string): code is CurrencyCode {
  return Object.prototype.hasOwnProperty.call(CURRENCIES, code);
}

function minorUnitsOf(currencyCode: CurrencyCode): number {
  return CURRENCIES[currencyCode].minorUnits;
}

/**
 * Converts a decimal amount ("3.99", "3", 3.99) into integer minor units.
 * Throws MoneyError for negative, non-finite, malformed or over-precise amounts
 * (e.g. "3.999" CAD) instead of silently rounding.
 */
export function toMinorUnits(amount: string | number, currencyCode: CurrencyCode): number {
  const raw = typeof amount === 'number' ? amount.toString() : amount.trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new MoneyError(`Invalid amount "${raw}": expected a non-negative decimal number`);
  }
  const value = new Decimal(raw);
  const minorUnits = minorUnitsOf(currencyCode);
  if (value.decimalPlaces() > minorUnits) {
    throw new MoneyError(`Amount "${raw}" has more than ${minorUnits} decimal places for ${currencyCode}`);
  }
  const minor = value.times(new Decimal(10).pow(minorUnits));
  if (minor.greaterThan(Number.MAX_SAFE_INTEGER)) {
    throw new MoneyError(`Amount "${raw}" is too large`);
  }
  return minor.toNumber();
}

/** Converts integer minor units back to a fixed-precision decimal string ("3.99"). */
export function fromMinorUnits(amountMinor: number, currencyCode: CurrencyCode): string {
  assertMinorUnits(amountMinor);
  const minorUnits = minorUnitsOf(currencyCode);
  return new Decimal(amountMinor).dividedBy(new Decimal(10).pow(minorUnits)).toFixed(minorUnits);
}

export function assertMinorUnits(amountMinor: number): void {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new MoneyError(`Invalid minor-unit amount ${amountMinor}: expected a non-negative safe integer`);
  }
}

/**
 * discountPercentage = ((regular - sale) / regular) * 100, rounded half-up to 2 decimals.
 *
 * Returns `null` instead of a number whenever a discount cannot be stated truthfully:
 * missing/invalid prices, a non-positive regular price, or a sale price above the regular
 * price. A sale price equal to the regular price yields 0.
 */
export function calculateDiscountPercentage(
  regularPriceMinor: number | null | undefined,
  salePriceMinor: number | null | undefined,
): number | null {
  if (regularPriceMinor == null || salePriceMinor == null) return null;
  if (!Number.isSafeInteger(regularPriceMinor) || !Number.isSafeInteger(salePriceMinor)) return null;
  if (regularPriceMinor <= 0 || salePriceMinor < 0 || salePriceMinor > regularPriceMinor) return null;
  return new Decimal(regularPriceMinor)
    .minus(salePriceMinor)
    .dividedBy(regularPriceMinor)
    .times(100)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toNumber();
}

/** Absolute savings in minor units, or null when a saving cannot be stated truthfully. */
export function calculateSavingsMinor(
  regularPriceMinor: number | null | undefined,
  salePriceMinor: number | null | undefined,
): number | null {
  return calculateDiscountPercentage(regularPriceMinor, salePriceMinor) === null
    ? null
    : (regularPriceMinor as number) - (salePriceMinor as number);
}

/** Adds amounts of the SAME currency. Throws if currencies differ. */
export function addMoney(a: Money, b: Money): Money {
  if (a.currencyCode !== b.currencyCode) {
    throw new MoneyError(`Cannot add ${a.currencyCode} and ${b.currencyCode} amounts`);
  }
  assertMinorUnits(a.amountMinor);
  assertMinorUnits(b.amountMinor);
  return { amountMinor: a.amountMinor + b.amountMinor, currencyCode: a.currencyCode };
}

/** Formats an amount for display, e.g. formatMoney(399, 'CAD', 'en-CA') -> "$3.99". */
export function formatMoney(amountMinor: number, currencyCode: CurrencyCode, locale = 'en-CA'): string {
  const decimal = fromMinorUnits(amountMinor, currencyCode);
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: currencyCode,
    currencyDisplay: 'narrowSymbol',
  }).format(Number(decimal));
}
