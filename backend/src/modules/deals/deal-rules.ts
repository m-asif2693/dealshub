import { createHash } from 'node:crypto';
import Decimal from 'decimal.js';
import { type CurrencyCode, MoneyError, toMinorUnits } from '../../utils/money';
import { endOfZonedDay, isValidIsoDate, startOfZonedDay } from '../../utils/zoned-time';

/**
 * Deal rules (spec 6): promotion types, price validation, discount calculation, unit prices,
 * validity dates and the status lifecycle. Pure functions; the service applies them.
 */

/**
 * sale         - a lower price for everyone ("$3.99, was $5.49")
 * multi_buy    - a price for several items ("2 for $5"); compared per item
 * member_price - a price for loyalty-program members only; labelled and kept out of "lowest price"
 */
export const PROMOTION_TYPES = ['sale', 'multi_buy', 'member_price'] as const;
export type PromotionType = (typeof PROMOTION_TYPES)[number];

/** What one price unit buys: an item (package/piece), or a kilogram / pound for products sold by weight. */
export const PRICE_UNITS = ['item', 'kg', 'lb'] as const;
export type PriceUnit = (typeof PRICE_UNITS)[number];

/**
 * Where an offer applies (OPEN_QUESTIONS #9): one store, or retailer-wide in a city, a province/state
 * or the whole country. Retailer-wide is never assumed for a store-specific offer.
 */
export const DEAL_SCOPES = ['store', 'city', 'region', 'national'] as const;
export type DealScope = (typeof DEAL_SCOPES)[number];

/** Spec 6.4. Only `active` deals are published as current offers. */
export const DEAL_STATUSES = ['pending_review', 'active', 'expired', 'stale', 'unverified', 'rejected'] as const;
export type DealStatus = (typeof DEAL_STATUSES)[number];

export const DEAL_ACTIONS = ['approve', 'reject', 'verify', 'mark_unverified', 'expire'] as const;
export type DealAction = (typeof DEAL_ACTIONS)[number];

const TRANSITIONS: Record<DealAction, readonly DealStatus[]> = {
  approve: ['pending_review'],
  reject: ['pending_review', 'stale', 'unverified'],
  verify: ['active', 'stale', 'unverified'],
  mark_unverified: ['active', 'stale'],
  expire: ['pending_review', 'active', 'stale', 'unverified'],
};

const RESULT: Record<DealAction, DealStatus> = {
  approve: 'active',
  reject: 'rejected',
  verify: 'active',
  mark_unverified: 'unverified',
  expire: 'expired',
};

export function canApply(action: DealAction, status: DealStatus): boolean {
  return TRANSITIONS[action].includes(status);
}

export function statusAfter(action: DealAction): DealStatus {
  return RESULT[action];
}

/** Largest price accepted (in major units), to catch slips like an extra zero. */
export const MAX_PRICE = '10000';
/** Discounts this large are usually typos; they need an explicit confirmation. */
export const LARGE_DISCOUNT_PERCENT = 80;
export const MAX_MULTI_BUY_QUANTITY = 99;
export const MAX_VALIDITY_DAYS = 366;

export interface PriceInput {
  promotionType: PromotionType;
  regularPrice: string | null;
  salePrice: string;
  multiBuyQuantity: number | null;
  currencyCode: CurrencyCode;
}

export interface ComputedPrices {
  regularPriceMinor: number | null;
  /** As advertised: the total for a multi-buy ("2 for $5" -> 500). */
  salePriceMinor: number;
  multiBuyQuantity: number | null;
  /** Price of one unit (item, kg or lb), rounded half-up to the minor unit. Used for sorting and comparisons. */
  effectivePriceMinor: number;
  /** Computed only when it can be stated truthfully (spec 6.3); never accepted from input. */
  discountPercentage: number | null;
  savingsMinor: number | null;
}

export interface FieldProblem {
  field: string;
  message: string;
}

export type PriceResult = { ok: true; prices: ComputedPrices; largeDiscount: boolean } | { ok: false; problems: FieldProblem[] };

function parseAmount(value: string, field: string, currencyCode: CurrencyCode, problems: FieldProblem[]): number | null {
  try {
    const minor = toMinorUnits(value, currencyCode);
    if (minor <= 0) {
      problems.push({ field, message: 'Enter a price above zero' });
      return null;
    }
    if (minor > toMinorUnits(MAX_PRICE, currencyCode)) {
      problems.push({ field, message: `Prices above ${MAX_PRICE} are not accepted. Check for a typo.` });
      return null;
    }
    return minor;
  } catch (error) {
    if (!(error instanceof MoneyError)) throw error;
    problems.push({ field, message: 'Enter a price like 3.99 (at most 2 decimals)' });
    return null;
  }
}

/** Validates prices for a promotion type and computes the per-unit price and the discount. */
export function computePrices(input: PriceInput): PriceResult {
  const problems: FieldProblem[] = [];
  const sale = parseAmount(input.salePrice, 'salePrice', input.currencyCode, problems);
  const regular = input.regularPrice ? parseAmount(input.regularPrice, 'regularPrice', input.currencyCode, problems) : null;

  let quantity: number | null = null;
  if (input.promotionType === 'multi_buy') {
    const value = input.multiBuyQuantity;
    if (value === null || !Number.isInteger(value) || value < 2 || value > MAX_MULTI_BUY_QUANTITY) {
      problems.push({ field: 'multiBuyQuantity', message: `Enter how many items the price is for (2 to ${MAX_MULTI_BUY_QUANTITY})` });
    } else quantity = value;
  } else if (input.multiBuyQuantity !== null) {
    problems.push({ field: 'multiBuyQuantity', message: 'Only multi-buy offers have a quantity' });
  }
  if (problems.length > 0 || sale === null) return { ok: false, problems };

  const perUnit = new Decimal(sale).dividedBy(quantity ?? 1);
  const effective = perUnit.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();

  let discount: number | null = null;
  let savings: number | null = null;
  if (regular !== null) {
    if (!perUnit.lessThan(regular)) {
      return {
        ok: false,
        problems: [
          {
            field: 'salePrice',
            message:
              quantity === null
                ? 'The sale price must be lower than the regular price'
                : 'The price per item must be lower than the regular price',
          },
        ],
      };
    }
    discount = new Decimal(regular).minus(perUnit).dividedBy(regular).times(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
    savings = regular - effective;
  }

  return {
    ok: true,
    prices: {
      regularPriceMinor: regular,
      salePriceMinor: sale,
      multiBuyQuantity: quantity,
      effectivePriceMinor: effective,
      discountPercentage: discount,
      savingsMinor: savings,
    },
    largeDiscount: discount !== null && discount >= LARGE_DISCOUNT_PERCENT,
  };
}

export interface UnitPrice {
  /** Price per `per`, in major units with 3 decimals ("0.199"). */
  amount: string;
  per: '100 g' | '100 mL' | 'item';
}

export const GRAMS_PER_POUND = '453.59237';

/**
 * Unit price for fair comparisons (spec 13): per 100 g or 100 mL for weights and volumes, per item
 * for counts. Returns null when there is nothing to compare (a single piece without a size).
 */
export function unitPrice(
  effectivePriceMinor: number,
  priceUnit: PriceUnit,
  size: { netValue: number; netUnit: 'g' | 'ml' | 'each' } | null,
  minorUnits = 2,
): UnitPrice | null {
  const price = new Decimal(effectivePriceMinor).dividedBy(new Decimal(10).pow(minorUnits));
  const round = (value: Decimal) => value.toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3);
  if (priceUnit === 'kg') return { amount: round(price.dividedBy(10)), per: '100 g' };
  if (priceUnit === 'lb') return { amount: round(price.dividedBy(GRAMS_PER_POUND).times(100)), per: '100 g' };
  if (!size || size.netValue <= 0) return null;
  if (size.netUnit === 'each') return size.netValue > 1 ? { amount: round(price.dividedBy(size.netValue)), per: 'item' } : null;
  return { amount: round(price.dividedBy(size.netValue).times(100)), per: size.netUnit === 'g' ? '100 g' : '100 mL' };
}

/**
 * A price that compares fairly across offers for the same product: per item, or per kilogram for
 * products sold by weight (a per-pound price is converted).
 */
export function comparablePriceMinor(effectivePriceMinor: number, priceUnit: PriceUnit): number {
  if (priceUnit !== 'lb') return effectivePriceMinor;
  return new Decimal(effectivePriceMinor).times(1000).dividedBy(GRAMS_PER_POUND).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export interface Validity {
  startsAt: Date | null;
  expiresAt: Date | null;
}

/**
 * Converts calendar dates entered for a store or city into instants: an offer valid "Nov 25 to Dec 1"
 * starts at 00:00 on Nov 25 and ends at 00:00 on Dec 2, in that place's time zone. Unknown dates
 * stay unknown (null).
 */
export function resolveValidity(
  startDate: string | null,
  expiryDate: string | null,
  timeZone: string,
  now: Date,
  options: { allowEnded: boolean },
): { ok: true; validity: Validity } | { ok: false; problems: FieldProblem[] } {
  const problems: FieldProblem[] = [];
  if (startDate && !isValidIsoDate(startDate)) problems.push({ field: 'startDate', message: 'Enter a real date' });
  if (expiryDate && !isValidIsoDate(expiryDate)) problems.push({ field: 'expiryDate', message: 'Enter a real date' });
  if (problems.length > 0) return { ok: false, problems };

  const startsAt = startDate ? startOfZonedDay(startDate, timeZone) : null;
  const expiresAt = expiryDate ? endOfZonedDay(expiryDate, timeZone) : null;
  if (startsAt && expiresAt) {
    if (expiresAt <= startsAt) return { ok: false, problems: [{ field: 'expiryDate', message: 'The offer must end on or after its start date' }] };
    const days = (expiresAt.getTime() - startsAt.getTime()) / 86_400_000;
    if (days > MAX_VALIDITY_DAYS + 1) {
      return { ok: false, problems: [{ field: 'expiryDate', message: `Offers can run for at most ${MAX_VALIDITY_DAYS} days` }] };
    }
  }
  if (expiresAt && expiresAt <= now && !options.allowEnded) {
    return { ok: false, problems: [{ field: 'expiryDate', message: 'This offer has already ended' }] };
  }
  return { ok: true, validity: { startsAt, expiresAt } };
}

/** Whether a deal is running at `now` (started, not ended). */
export function isRunning(validity: Validity, now: Date): boolean {
  return (!validity.startsAt || validity.startsAt <= now) && (!validity.expiresAt || validity.expiresAt > now);
}

/** Identifies the same offer entered twice: same product, place, promotion, price and dates. */
export function dealDedupeKey(parts: {
  productId: string;
  retailerId: string;
  scope: DealScope;
  storeId: string | null;
  regionId: string | null;
  cityIds: string[];
  promotionType: PromotionType;
  salePriceMinor: number;
  multiBuyQuantity: number | null;
  priceUnit: PriceUnit;
  startDate: string | null;
  expiryDate: string | null;
}): string {
  const canonical = JSON.stringify([
    parts.productId,
    parts.retailerId,
    parts.scope,
    parts.storeId,
    parts.regionId,
    [...parts.cityIds].sort(),
    parts.promotionType,
    parts.salePriceMinor,
    parts.multiBuyQuantity,
    parts.priceUnit,
    parts.startDate,
    parts.expiryDate,
  ]);
  return createHash('sha256').update(canonical).digest('hex');
}
