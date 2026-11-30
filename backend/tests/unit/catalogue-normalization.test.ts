import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  compareProducts,
  type MatchSubject,
  REVIEW_THRESHOLD,
  tokenSimilarity,
  tokensEquivalent,
} from '../../src/modules/catalogue/matching/compare';
import { expandUpcE, gtinCheckDigit, looksLikeBarcode, normalizeBarcode } from '../../src/modules/catalogue/normalization/gtin';
import {
  brandKey,
  computeIdentity,
  detectBrandKey,
  detectFlags,
  nameTokens,
  searchTokens,
} from '../../src/modules/catalogue/normalization/identity';
import { extractSize, formatNetQuantity, parseSize, sizesEqual } from '../../src/modules/catalogue/normalization/size';
import { foldText, tokenize } from '../../src/modules/catalogue/normalization/text';

interface Vectors {
  fold: { input: string; output: string }[];
  tokenize: { input: string; output: string[] }[];
  brandKeys: { input: string; output: string | null }[];
  barcodes: ({ input: string; ok: true; code: string; format: string; gtin: string } | { input: string; ok: false; problem: string })[];
  sizes: (
    | { input: string; ok: true; packCount: number; quantity: number; unit: string; netValue: number; netUnit: string; display: string }
    | { input: string; ok: false; problem: string }
  )[];
  extractSize: { input: string; display: string | null; rest: string | null }[];
}

const vectors = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../contracts/normalization/vectors.json'), 'utf8'),
) as Vectors;

describe('shared normalisation vectors (contracts/normalization/vectors.json)', () => {
  it.each(vectors.fold)('folds "$input"', ({ input, output }) => {
    expect(foldText(input)).toBe(output);
  });

  it.each(vectors.tokenize)('tokenizes "$input"', ({ input, output }) => {
    expect(tokenize(input)).toEqual(output);
  });

  it.each(vectors.brandKeys)('builds the brand key of "$input"', ({ input, output }) => {
    expect(brandKey(input)).toBe(output);
  });

  it.each(vectors.barcodes)('normalises barcode "$input"', (vector) => {
    const result = normalizeBarcode(vector.input);
    if (vector.ok) {
      expect(result).toEqual({ ok: true, code: vector.code, format: vector.format, gtin: vector.gtin });
    } else {
      expect(result).toMatchObject({ ok: false, problem: vector.problem });
    }
  });

  it.each(vectors.sizes)('parses size "$input"', (vector) => {
    const result = parseSize(vector.input);
    if (vector.ok) {
      const { input: _input, ...expected } = vector;
      expect(result).toEqual(expected);
    } else {
      expect(result).toMatchObject({ ok: false, problem: vector.problem });
    }
  });

  it.each(vectors.extractSize)('extracts the size from "$input"', ({ input, display, rest }) => {
    const result = extractSize(input);
    if (display === null) expect(result).toBeNull();
    else expect(result).toMatchObject({ size: { display }, rest });
  });
});

describe('barcodes', () => {
  it('computes GS1 check digits', () => {
    expect(gtinCheckDigit('03600029145')).toBe(2);
    expect(gtinCheckDigit('400638133393')).toBe(1);
  });

  it('expands UPC-E codes and rejects invalid ones', () => {
    expect(expandUpcE('01234565')).toBe('012345000065');
    expect(expandUpcE('01234566')).toBeNull();
    expect(expandUpcE('91234565')).toBeNull();
  });

  it('explains every rejection in plain words', () => {
    const result = normalizeBarcode('212345678909');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/in-store, coupon or variable-weight/);
  });

  it('recognises barcode-like search input', () => {
    expect(looksLikeBarcode('0 36000 29145 2')).toBe(true);
    expect(looksLikeBarcode('milk 2')).toBe(false);
    expect(looksLikeBarcode('1234567')).toBe(false);
  });
});

describe('sizes', () => {
  it('treats equivalent quantities as the same size', () => {
    const halfGallon = parseSize('64 fl oz');
    const metric = parseSize('1.89 L');
    if (!halfGallon.ok || !metric.ok) throw new Error('expected valid sizes');
    expect(sizesEqual(halfGallon, metric)).toBe(true);
    const oneLitre = parseSize('1 L');
    if (!oneLitre.ok) throw new Error('expected a valid size');
    expect(sizesEqual(metric, oneLitre)).toBe(false);
  });

  it('never compares weight with volume', () => {
    const grams = parseSize('750 g');
    const millilitres = parseSize('750 mL');
    if (!grams.ok || !millilitres.ok) throw new Error('expected valid sizes');
    expect(sizesEqual(grams, millilitres)).toBe(false);
  });

  it('formats base quantities for people', () => {
    expect(formatNetQuantity(2000, 'ml')).toBe('2 L');
    expect(formatNetQuantity(750, 'g')).toBe('750 g');
    expect(formatNetQuantity(1500, 'g')).toBe('1.5 kg');
    expect(formatNetQuantity(12, 'each')).toBe('12 ct');
  });

  it('rejects impossible pack counts', () => {
    expect(parseSize('0 x 355 mL')).toMatchObject({ ok: false, problem: 'zero' });
    expect(parseSize('900 x 1 g')).toMatchObject({ ok: false, problem: 'too_large' });
  });
});

describe('product identity', () => {
  it('removes brand, size and filler words from names', () => {
    expect(computeIdentity('Natrel 2% Milk 2 L', 'Natrel')).toEqual({
      version: 2,
      brandKey: 'natrel',
      tokens: ['2%', 'milk'],
      flags: ['pct:2'],
    });
    expect(nameTokens('Homogenized Milk 4 L', null)).toEqual(['milk', 'whole']);
    expect(nameTokens('Greek Yoghurt, Plain', null)).toEqual(['greek', 'plain', 'yogurt']);
  });

  it('removes the brand phrase but keeps brand words used elsewhere in the name', () => {
    expect(nameTokens('Milk Farm Chocolate Milk', brandKey('Milk Farm'))).toEqual(['chocolate', 'milk']);
    expect(nameTokens('Chocolate Milk by Milk Farm', brandKey('Milk Farm'))).toEqual(['chocolate', 'milk']);
    expect(nameTokens('E2E Yogurt x38 Greek Yogurt', brandKey('E2E Yogurt x38'))).toEqual(['greek', 'yogurt']);
  });

  it('detects variant markers', () => {
    expect(detectFlags(foldText('Natrel Organic Lactose-Free 1% Milk'))).toEqual(['lactose_free', 'organic', 'pct:1']);
    expect(detectFlags(foldText('Coca-Cola Zero Sugar'))).toEqual(['sugar_free']);
    expect(detectFlags(foldText('Diet Coke'))).toEqual(['diet']);
  });

  it('detects a known brand at the start of a listing name', () => {
    const known = ['natrel', 'presidents choice', 'president'];
    expect(detectBrandKey("President's Choice Free From Chicken", known)).toBe('presidents choice');
    expect(detectBrandKey('Natrel 2% Milk 2L', known)).toBe('natrel');
    expect(detectBrandKey('Milk 2L', known)).toBeNull();
    // Keys are word sequences, so brands with digits ("E2E", "7UP") are recognised too.
    expect(detectBrandKey('7UP Lemon-Lime 2L', [brandKey('7UP')!])).toBe('7 up');
  });

  it('builds search words from brand, name and size', () => {
    expect(searchTokens('Natrel', '2% Milk', '2 L')).toEqual(['2', '2%', 'l', 'milk', 'natrel']);
  });
});

function subject(overrides: Omit<Partial<MatchSubject>, 'size' | 'brand'> & { name: string; brand?: string | null; size?: string | null }): MatchSubject {
  const { name, brand = null, size = null, ...rest } = overrides;
  const parsed = size ? parseSize(size) : null;
  if (parsed && !parsed.ok) throw new Error(`bad size ${size}`);
  return {
    id: null,
    displayName: name,
    brand,
    identity: computeIdentity(name, brand),
    size: parsed && parsed.ok ? parsed : null,
    soldBy: 'package',
    gtins: [],
    categoryId: null,
    attributes: {},
    ...rest,
  };
}

describe('product matching (spec 5.3)', () => {
  it('treats the spec examples as uncertain matches that need a person', () => {
    const milk = subject({ name: 'Milk', size: '2L' });
    for (const other of [subject({ name: 'Dairy Milk 2 Litres', size: '2 L' }), subject({ name: 'Whole Milk', size: '2L' })]) {
      const result = compareProducts(milk, other);
      expect(result.verdict).toBe('probable');
      expect(result.score).toBeGreaterThanOrEqual(REVIEW_THRESHOLD);
      expect(result.reasons).toContain('Same size (2 L)');
    }
  });

  it('prefers barcodes: a shared barcode is an exact match whatever the names say', () => {
    const a = subject({ name: '2% Milk', brand: 'Natrel', size: '2 L', gtins: ['00036000291452'] });
    const b = subject({ name: 'Partly Skimmed Milk', brand: 'Natrel', size: '2000 mL', gtins: ['00036000291452'] });
    expect(compareProducts(a, b)).toMatchObject({ verdict: 'exact', method: 'barcode', score: 1 });
  });

  it('never matches different package sizes or brands as exact', () => {
    const base = subject({ name: '2% Milk', brand: 'Natrel', size: '2 L' });
    const bigger = compareProducts(base, subject({ name: '2% Milk', brand: 'Natrel', size: '4 L' }));
    expect(bigger.verdict).toBe('alternative');
    expect(bigger.conflicts).toContain('Different sizes (2 L vs 4 L)');
    const otherBrand = compareProducts(base, subject({ name: '2% Milk', brand: 'Lactantia', size: '2 L' }));
    expect(otherBrand.verdict).toBe('alternative');
    expect(otherBrand.conflicts[0]).toMatch(/Different brands/);
  });

  it('keeps variants apart (organic, fat percentage, diet vs zero)', () => {
    const regular = subject({ name: '2% Milk', brand: 'Natrel', size: '2 L' });
    expect(compareProducts(regular, subject({ name: 'Organic 2% Milk', brand: 'Natrel', size: '2 L' })).verdict).toBe('alternative');
    expect(compareProducts(regular, subject({ name: '1% Milk', brand: 'Natrel', size: '2 L' })).verdict).toBe('alternative');
    const diet = subject({ name: 'Diet Coke', brand: 'Coca-Cola', size: '2 L' });
    const zero = subject({ name: 'Coca-Cola Zero Sugar', brand: 'Coca-Cola', size: '2 L' });
    expect(compareProducts(diet, zero).verdict).not.toBe('exact');
    expect(compareProducts(diet, zero).verdict).not.toBe('probable');
  });

  it('confirms identity when brand, size and normalised name agree', () => {
    const a = subject({ name: 'Natrel 2% Milk', brand: 'Natrel', size: '2 L' });
    const b = subject({ name: '2 % Milk', brand: 'NATREL', size: '2000 ml' });
    expect(compareProducts(a, b)).toMatchObject({ verdict: 'exact', method: 'normalized_identity', score: 0.95 });
  });

  it('sends near-identical names with one missing detail to review', () => {
    const a = subject({ name: '2% Milk', brand: 'Natrel', size: '2 L' });
    const b = subject({ name: 'Milk 2%', brand: null, size: '2 L' });
    const result = compareProducts(a, b);
    expect(result.verdict).toBe('probable');
    expect(result.differences[0]).toMatch(/Only one has a brand/);
  });

  it('reports conflicting attributes', () => {
    const a = subject({ name: 'Cheddar Cheese', brand: 'Black Diamond', size: '400 g', attributes: { age: 'mild' } });
    const b = subject({ name: 'Cheddar Cheese', brand: 'Black Diamond', size: '400 g', attributes: { age: 'old' } });
    expect(compareProducts(a, b)).toMatchObject({ verdict: 'alternative', conflicts: ['Different age (mild vs old)'] });
  });

  it('compares words tolerantly (plurals, one typo) but never numbers', () => {
    expect(tokensEquivalent('eggs', 'egg')).toBe(true);
    expect(tokensEquivalent('tomatoes', 'tomato')).toBe(true);
    expect(tokensEquivalent('berries', 'berry')).toBe(true);
    expect(tokensEquivalent('chicken', 'chiken')).toBe(true);
    expect(tokensEquivalent('milk', 'mild')).toBe(false);
    expect(tokensEquivalent('2%', '1%')).toBe(false);
    expect(tokenSimilarity(['large', 'eggs'], ['egg', 'large'])).toBe(1);
    expect(tokenSimilarity([], [])).toBe(1);
    expect(tokenSimilarity(['milk'], [])).toBe(0);
  });

  it('treats unrelated products as different', () => {
    const result = compareProducts(subject({ name: 'Bananas', soldBy: 'weight' }), subject({ name: 'Basmati Rice', size: '2 kg' }));
    expect(result.verdict).toBe('different');
  });
});
