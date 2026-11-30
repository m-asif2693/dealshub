import {
  addMoney,
  calculateDiscountPercentage,
  calculateSavingsMinor,
  formatMoney,
  fromMinorUnits,
  isSupportedCurrency,
  MoneyError,
  toMinorUnits,
} from '../../src/utils/money';

describe('toMinorUnits', () => {
  it.each([
    ['3.99', 399],
    ['5.49', 549],
    ['0', 0],
    ['10', 1000],
    ['10.5', 1050],
    [' 4.35 ', 435],
    [3.99, 399],
    [4.35, 435],
  ])('converts %p to %p minor units without float error', (input, expected) => {
    expect(toMinorUnits(input, 'CAD')).toBe(expected);
  });

  it.each(['-1', 'abc', '1e3', '', '1.005', '3.999', '.5', '5.'])('rejects %p', (input) => {
    expect(() => toMinorUnits(input, 'CAD')).toThrow(MoneyError);
  });

  it('rejects binary-float artefacts instead of silently rounding them', () => {
    expect(() => toMinorUnits(0.1 + 0.2, 'USD')).toThrow(MoneyError);
    expect(() => toMinorUnits(Number.NaN, 'USD')).toThrow(MoneyError);
  });

  it('rejects amounts beyond the safe integer range', () => {
    expect(() => toMinorUnits('99999999999999999', 'CAD')).toThrow(MoneyError);
  });
});

describe('fromMinorUnits', () => {
  it('formats minor units as a fixed-precision decimal string', () => {
    expect(fromMinorUnits(399, 'CAD')).toBe('3.99');
    expect(fromMinorUnits(5, 'USD')).toBe('0.05');
    expect(fromMinorUnits(0, 'CAD')).toBe('0.00');
  });

  it('rejects negative or fractional minor units', () => {
    expect(() => fromMinorUnits(-1, 'CAD')).toThrow(MoneyError);
    expect(() => fromMinorUnits(1.5, 'CAD')).toThrow(MoneyError);
  });
});

describe('calculateDiscountPercentage', () => {
  it('matches the specification example: $5.49 -> $3.99 is 27.32%', () => {
    expect(calculateDiscountPercentage(549, 399)).toBe(27.32);
  });

  it.each([
    [1000, 500, 50],
    [300, 200, 33.33],
    [300, 100, 66.67],
    [100, 100, 0],
    [100, 0, 100],
  ])('regular %p, sale %p -> %p%%', (regular, sale, expected) => {
    expect(calculateDiscountPercentage(regular, sale)).toBe(expected);
  });

  it.each([
    ['sale above regular', 399, 549],
    ['zero regular price', 0, 0],
    ['missing regular price', null, 399],
    ['missing sale price', 549, undefined],
    ['fractional minor units', 549.5, 399],
    ['negative sale price', 549, -1],
  ])('returns null (never a made-up number) for %s', (_label, regular, sale) => {
    expect(calculateDiscountPercentage(regular as number, sale as number)).toBeNull();
  });
});

describe('calculateSavingsMinor', () => {
  it('returns the absolute saving or null', () => {
    expect(calculateSavingsMinor(549, 399)).toBe(150);
    expect(calculateSavingsMinor(399, 549)).toBeNull();
  });
});

describe('addMoney', () => {
  it('adds amounts of the same currency', () => {
    expect(addMoney({ amountMinor: 399, currencyCode: 'CAD' }, { amountMinor: 101, currencyCode: 'CAD' })).toEqual({
      amountMinor: 500,
      currencyCode: 'CAD',
    });
  });

  it('refuses to mix CAD and USD', () => {
    expect(() =>
      addMoney({ amountMinor: 399, currencyCode: 'CAD' }, { amountMinor: 399, currencyCode: 'USD' }),
    ).toThrow(/Cannot add CAD and USD/);
  });
});

describe('currency helpers', () => {
  it('recognises supported currencies only', () => {
    expect(isSupportedCurrency('CAD')).toBe(true);
    expect(isSupportedCurrency('USD')).toBe(true);
    expect(isSupportedCurrency('EUR')).toBe(false);
    expect(isSupportedCurrency('toString')).toBe(false);
  });

  it('formats amounts for display', () => {
    expect(formatMoney(399, 'CAD', 'en-CA')).toBe('$3.99');
    expect(formatMoney(123456, 'USD', 'en-US')).toBe('$1,234.56');
  });
});
