import { normalizePostalCode, postalCodeMatchesPrefixes } from '../../src/utils/postal-code';

describe('normalizePostalCode - Canada', () => {
  it.each([
    ['M5V 2T6', 'M5V 2T6'],
    ['m5v2t6', 'M5V 2T6'],
    ['M5V-2T6', 'M5V 2T6'],
    ['  k1a 0b1 ', 'K1A 0B1'],
  ])('normalises %p to %p', (input, expected) => {
    expect(normalizePostalCode('CA_POSTAL_CODE', input)).toEqual({ valid: true, normalized: expected });
  });

  it.each([
    ['D5V 2T6', 'first letter D is never used'],
    ['W1A 1A1', 'first letter W is never used'],
    ['Z1A 1A1', 'first letter Z is never used'],
    ['M5O 2T6', 'O is not used in position 3'],
    ['M5V 2T', 'too short'],
    ['12345', 'a US ZIP code'],
    ['M5V 2T66', 'too long'],
  ])('rejects %p (%s)', (input) => {
    const result = normalizePostalCode('CA_POSTAL_CODE', input);
    expect(result.valid).toBe(false);
  });
});

describe('normalizePostalCode - United States', () => {
  it.each([
    ['10001', '10001'],
    ['10001-1234', '10001-1234'],
    ['100011234', '10001-1234'],
    ['10001 1234', '10001-1234'],
  ])('normalises %p to %p', (input, expected) => {
    expect(normalizePostalCode('US_ZIP_CODE', input)).toEqual({ valid: true, normalized: expected });
  });

  it.each(['1000', 'ABCDE', '10001-12', 'M5V 2T6'])('rejects %p', (input) => {
    expect(normalizePostalCode('US_ZIP_CODE', input).valid).toBe(false);
  });
});

describe('postalCodeMatchesPrefixes', () => {
  it('accepts codes inside the configured prefixes', () => {
    expect(postalCodeMatchesPrefixes('M5V 2T6', ['M'])).toBe(true);
    expect(postalCodeMatchesPrefixes('10001', ['100', '101'])).toBe(true);
  });

  it('rejects codes outside the configured prefixes', () => {
    expect(postalCodeMatchesPrefixes('L5B 1M2', ['M'])).toBe(false);
  });

  it('treats an empty prefix list as unrestricted', () => {
    expect(postalCodeMatchesPrefixes('L5B 1M2', [])).toBe(true);
  });
});
