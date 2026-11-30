import {
  canApply,
  comparablePriceMinor,
  computePrices,
  dealDedupeKey,
  isRunning,
  resolveValidity,
  statusAfter,
  unitPrice,
} from '../../src/modules/deals/deal-rules';
import { addDaysToIsoDate, endOfZonedDay, isValidIsoDate, startOfZonedDay, zonedIsoDate } from '../../src/utils/zoned-time';

const TORONTO = 'America/Toronto';

describe('calendar dates in a time zone', () => {
  it('starts days at local midnight, in winter and in summer', () => {
    expect(startOfZonedDay('2026-11-25', TORONTO).toISOString()).toBe('2026-11-25T05:00:00.000Z');
    expect(startOfZonedDay('2026-07-01', TORONTO).toISOString()).toBe('2026-07-01T04:00:00.000Z');
    expect(startOfZonedDay('2026-07-01', 'America/Vancouver').toISOString()).toBe('2026-07-01T07:00:00.000Z');
  });

  it('handles the days daylight saving time changes', () => {
    // Clocks go forward on 2026-03-08 and back on 2026-11-01 at 02:00 local time.
    expect(startOfZonedDay('2026-03-08', TORONTO).toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(endOfZonedDay('2026-03-08', TORONTO).toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(startOfZonedDay('2026-11-01', TORONTO).toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(endOfZonedDay('2026-11-01', TORONTO).toISOString()).toBe('2026-11-02T05:00:00.000Z');
  });

  it('reads the local date of an instant and validates dates', () => {
    expect(zonedIsoDate(new Date('2026-11-26T04:30:00Z'), TORONTO)).toBe('2026-11-25');
    expect(zonedIsoDate(new Date('2026-11-26T05:30:00Z'), TORONTO)).toBe('2026-11-26');
    expect(addDaysToIsoDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2028-02-29')).toBe(true);
    expect(isValidIsoDate('2026-1-5')).toBe(false);
  });
});

function prices(overrides: Partial<Parameters<typeof computePrices>[0]> = {}) {
  return computePrices({ promotionType: 'sale', regularPrice: '5.49', salePrice: '3.99', multiBuyQuantity: null, currencyCode: 'CAD', ...overrides });
}

describe('prices and discounts (spec 6.3)', () => {
  it('computes the specification example: $5.49 -> $3.99 is 27.32 % off', () => {
    expect(prices()).toEqual({
      ok: true,
      largeDiscount: false,
      prices: {
        regularPriceMinor: 549,
        salePriceMinor: 399,
        multiBuyQuantity: null,
        effectivePriceMinor: 399,
        discountPercentage: 27.32,
        savingsMinor: 150,
      },
    });
  });

  it('never states a discount without a valid regular price', () => {
    expect(prices({ regularPrice: null })).toMatchObject({ ok: true, prices: { discountPercentage: null, savingsMinor: null } });
    expect(prices({ salePrice: '5.49' })).toMatchObject({ ok: false, problems: [{ field: 'salePrice', message: expect.stringMatching(/lower than the regular/) }] });
    expect(prices({ salePrice: '5.99' })).toMatchObject({ ok: false });
  });

  it('compares multi-buy offers per item', () => {
    expect(prices({ promotionType: 'multi_buy', regularPrice: '3.49', salePrice: '5', multiBuyQuantity: 2 })).toMatchObject({
      ok: true,
      prices: { salePriceMinor: 500, multiBuyQuantity: 2, effectivePriceMinor: 250, discountPercentage: 28.37, savingsMinor: 99 },
    });
    // 3 for $5: $1.666... each, rounded half-up for display; the discount uses the exact value.
    expect(prices({ promotionType: 'multi_buy', regularPrice: '2.00', salePrice: '5.00', multiBuyQuantity: 3 })).toMatchObject({
      ok: true,
      prices: { effectivePriceMinor: 167, discountPercentage: 16.67 },
    });
    expect(prices({ promotionType: 'multi_buy', multiBuyQuantity: null })).toMatchObject({ ok: false, problems: [{ field: 'multiBuyQuantity' }] });
    expect(prices({ multiBuyQuantity: 2 })).toMatchObject({ ok: false, problems: [{ field: 'multiBuyQuantity' }] });
  });

  it('rejects malformed, zero, over-precise and implausible prices', () => {
    expect(prices({ salePrice: '3.999' })).toMatchObject({ ok: false, problems: [{ field: 'salePrice', message: expect.stringMatching(/at most 2 decimals/) }] });
    expect(prices({ salePrice: '0' })).toMatchObject({ ok: false, problems: [{ field: 'salePrice', message: 'Enter a price above zero' }] });
    expect(prices({ regularPrice: '20000', salePrice: '15000' })).toMatchObject({ ok: false });
  });

  it('flags unusually large discounts for confirmation', () => {
    expect(prices({ regularPrice: '39.99', salePrice: '3.99' })).toMatchObject({ ok: true, largeDiscount: true, prices: { discountPercentage: 90.02 } });
  });
});

describe('unit prices (spec 13)', () => {
  it('prices packages per 100 mL / 100 g and counts per item', () => {
    expect(unitPrice(399, 'item', { netValue: 2000, netUnit: 'ml' })).toEqual({ amount: '0.200', per: '100 mL' });
    expect(unitPrice(299, 'item', { netValue: 1000, netUnit: 'g' })).toEqual({ amount: '0.299', per: '100 g' });
    expect(unitPrice(499, 'item', { netValue: 12, netUnit: 'each' })).toEqual({ amount: '0.416', per: 'item' });
    expect(unitPrice(199, 'item', null)).toBeNull();
  });

  it('converts prices by weight, including per-pound prices', () => {
    expect(unitPrice(440, 'kg', null)).toEqual({ amount: '0.440', per: '100 g' });
    expect(unitPrice(199, 'lb', null)).toEqual({ amount: '0.439', per: '100 g' });
    expect(comparablePriceMinor(199, 'lb')).toBe(439);
    expect(comparablePriceMinor(440, 'kg')).toBe(440);
  });
});

describe('validity dates', () => {
  const now = new Date('2026-11-25T15:00:00Z');

  it('stores the end of the last day in the local time zone; unknown dates stay unknown', () => {
    expect(resolveValidity('2026-11-25', '2026-12-01', TORONTO, now, { allowEnded: false })).toEqual({
      ok: true,
      validity: { startsAt: new Date('2026-11-25T05:00:00Z'), expiresAt: new Date('2026-12-02T05:00:00Z') },
    });
    expect(resolveValidity(null, null, TORONTO, now, { allowEnded: false })).toEqual({ ok: true, validity: { startsAt: null, expiresAt: null } });
  });

  it('rejects impossible, reversed, ended and over-long periods', () => {
    expect(resolveValidity('2026-11-30', '2026-11-29', TORONTO, now, { allowEnded: false })).toMatchObject({ ok: false });
    expect(resolveValidity(null, '2026-11-24', TORONTO, now, { allowEnded: false })).toMatchObject({
      ok: false,
      problems: [{ field: 'expiryDate', message: 'This offer has already ended' }],
    });
    expect(resolveValidity(null, '2026-11-24', TORONTO, now, { allowEnded: true })).toMatchObject({ ok: true });
    expect(resolveValidity('2026-01-01', '2027-06-01', TORONTO, now, { allowEnded: false })).toMatchObject({ ok: false });
    expect(resolveValidity('2026-02-30', null, TORONTO, now, { allowEnded: false })).toMatchObject({ ok: false });
  });

  it('knows whether an offer is running', () => {
    expect(isRunning({ startsAt: new Date('2026-11-25T05:00:00Z'), expiresAt: new Date('2026-12-02T05:00:00Z') }, now)).toBe(true);
    expect(isRunning({ startsAt: new Date('2026-11-26T05:00:00Z'), expiresAt: null }, now)).toBe(false);
    expect(isRunning({ startsAt: null, expiresAt: new Date('2026-11-25T14:00:00Z') }, now)).toBe(false);
  });
});

describe('status lifecycle (spec 6.4)', () => {
  it('allows only meaningful transitions', () => {
    expect(canApply('approve', 'pending_review')).toBe(true);
    expect(canApply('approve', 'active')).toBe(false);
    expect(canApply('verify', 'stale')).toBe(true);
    expect(canApply('verify', 'expired')).toBe(false);
    expect(canApply('reject', 'active')).toBe(false);
    expect(canApply('expire', 'expired')).toBe(false);
    expect(statusAfter('mark_unverified')).toBe('unverified');
    expect(statusAfter('verify')).toBe('active');
  });

  it('identifies the same offer whatever the order of its cities', () => {
    const base = {
      productId: 'p',
      retailerId: 'r',
      scope: 'national' as const,
      storeId: null,
      regionId: null,
      cityIds: ['a', 'b'],
      promotionType: 'sale' as const,
      salePriceMinor: 399,
      multiBuyQuantity: null,
      priceUnit: 'item' as const,
      startDate: '2026-11-25',
      expiryDate: '2026-12-01',
    };
    expect(dealDedupeKey(base)).toBe(dealDedupeKey({ ...base, cityIds: ['b', 'a'] }));
    expect(dealDedupeKey(base)).not.toBe(dealDedupeKey({ ...base, salePriceMinor: 349 }));
  });
});
