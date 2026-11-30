import Decimal from 'decimal.js';
import { foldText, formatNumber } from './text';

/**
 * Package sizes: parsing ("2 x 500 mL", "750g", "64 fl oz", "a dozen"), formatting and conversion
 * to a base unit (grams, millilitres or a count) so that sizes and, later, unit prices compare
 * fairly. US customary units (oz, lb, fl oz, pt, qt, gal) use their US definitions.
 * Mirrored by scrapers/normalizers/size.py (contracts/normalization/vectors.json).
 */

export const SIZE_UNITS = ['mg', 'g', 'kg', 'oz', 'lb', 'ml', 'cl', 'l', 'fl_oz', 'pt', 'qt', 'gal', 'each'] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];

export const NET_UNITS = ['g', 'ml', 'each'] as const;
export type NetUnit = (typeof NET_UNITS)[number];

const UNITS: Record<SizeUnit, { base: NetUnit; factor: string; label: string }> = {
  mg: { base: 'g', factor: '0.001', label: 'mg' },
  g: { base: 'g', factor: '1', label: 'g' },
  kg: { base: 'g', factor: '1000', label: 'kg' },
  oz: { base: 'g', factor: '28.349523125', label: 'oz' },
  lb: { base: 'g', factor: '453.59237', label: 'lb' },
  ml: { base: 'ml', factor: '1', label: 'mL' },
  cl: { base: 'ml', factor: '10', label: 'cL' },
  l: { base: 'ml', factor: '1000', label: 'L' },
  fl_oz: { base: 'ml', factor: '29.5735295625', label: 'fl oz' },
  pt: { base: 'ml', factor: '473.176473', label: 'pt' },
  qt: { base: 'ml', factor: '946.352946', label: 'qt' },
  gal: { base: 'ml', factor: '3785.411784', label: 'gal' },
  each: { base: 'each', factor: '1', label: 'ct' },
};

/** Spellings found on packages and retailer listings, after foldText(). */
const UNIT_ALIASES: Record<string, SizeUnit> = {
  'fluid ounces': 'fl_oz', 'fluid ounce': 'fl_oz', 'fl oz': 'fl_oz', floz: 'fl_oz',
  milligrams: 'mg', milligram: 'mg', mg: 'mg',
  kilograms: 'kg', kilogram: 'kg', kilogrammes: 'kg', kilogramme: 'kg', kilos: 'kg', kilo: 'kg', kgs: 'kg', kg: 'kg',
  grams: 'g', gram: 'g', grammes: 'g', gramme: 'g', grs: 'g', gr: 'g', g: 'g',
  pounds: 'lb', pound: 'lb', lbs: 'lb', lb: 'lb',
  ounces: 'oz', ounce: 'oz', oz: 'oz',
  millilitres: 'ml', millilitre: 'ml', milliliters: 'ml', milliliter: 'ml', mls: 'ml', ml: 'ml',
  centilitres: 'cl', centilitre: 'cl', centiliters: 'cl', centiliter: 'cl', cl: 'cl',
  litres: 'l', litre: 'l', liters: 'l', liter: 'l', ltr: 'l', lt: 'l', l: 'l',
  gallons: 'gal', gallon: 'gal', gal: 'gal',
  quarts: 'qt', quart: 'qt', qt: 'qt',
  pints: 'pt', pint: 'pt', pt: 'pt',
  count: 'each', ct: 'each', each: 'each', ea: 'each', pieces: 'each', piece: 'each', pcs: 'each', pc: 'each',
  units: 'each', unit: 'each', un: 'each',
};

const UNIT = `(${Object.keys(UNIT_ALIASES)
  .sort((a, b) => b.length - a.length)
  .map((alias) => alias.replace(/ /g, '\\s*'))
  .join('|')})(?![a-z])`;
const NUM = '(\\d+(?:\\.\\d+)?)';
const INT = '(\\d+)';
const START = '(?<![\\d.])';
const PACK_WORD = '(?:pk|pack|packs)';

type Shape = 'multi' | 'reverse' | 'pack' | 'pack_after' | 'single' | 'dozen';

/** Size patterns in priority order; groups give [packCount?, quantity, unit] in a known layout. */
const PATTERNS: { shape: Shape; source: string }[] = [
  { shape: 'multi', source: `${START}${INT}\\s*(?:x|${PACK_WORD}\\s+of)\\s*${NUM}\\s*${UNIT}` },
  { shape: 'reverse', source: `${START}${NUM}\\s*${UNIT}\\s*x\\s*${INT}(?![\\d.])` },
  { shape: 'pack', source: `${START}${INT}\\s*${PACK_WORD}\\s*(?:of\\s*)?(?:x\\s*)?${NUM}\\s*${UNIT}` },
  { shape: 'pack_after', source: `${START}${NUM}\\s*${UNIT}\\s*(?:x\\s*)?${INT}\\s*${PACK_WORD}(?![a-z])` },
  { shape: 'single', source: `${START}${NUM}\\s*${UNIT}` },
  { shape: 'dozen', source: `(?:${START}${INT}\\s*|half\\s+|a\\s+)?dozen(?![a-z])` },
];

export interface ParsedSize {
  packCount: number;
  /** Quantity of one item, in `unit`. */
  quantity: number;
  unit: SizeUnit;
  /** Total quantity in the base unit (g, ml or a count). */
  netValue: number;
  netUnit: NetUnit;
  /** "2 L", "6 × 355 mL", "12 ct". */
  display: string;
}

export type SizeProblem = 'empty' | 'format' | 'zero' | 'too_large';

export type SizeResult = ({ ok: true } & ParsedSize) | { ok: false; problem: SizeProblem; message: string };

const SIZE_MESSAGES: Record<SizeProblem, string> = {
  empty: 'Enter the package size',
  format: 'Use a size like "2 L", "750 g", "6 x 355 mL" or "12 ct"',
  zero: 'The size must be greater than zero',
  too_large: 'This size is too large for a grocery product',
};

const MAX_PACK_COUNT = 500;
/** 100 kg / 100 L / 10,000 items. */
const MAX_NET: Record<NetUnit, number> = { g: 100_000, ml: 100_000, each: 10_000 };

/** Fractions ("1/2 gal", "½ L") become decimals before folding (folding would drop the slash). */
function prepare(input: string): string {
  // NFKC turns the one-half sign into "1", FRACTION SLASH (U+2044), "2"; use a plain slash instead.
  const withSlashes = input.normalize('NFKC').replace(/\u2044/g, '/');
  const decimals = withSlashes.replace(/(?<![\d.])(\d+)\s*\/\s*(\d+)(?![\d.])/g, (match, numerator: string, denominator: string) => {
    const d = Number(denominator);
    return d === 0 ? match : ` ${formatNumber(Number(numerator) / d, 4)} `;
  });
  return foldText(decimals);
}

function unitFromAlias(alias: string): SizeUnit | null {
  return UNIT_ALIASES[alias.replace(/\s+/g, ' ')] ?? null;
}

/** Builds a size from its parts, or explains why it is not acceptable. */
export function buildSize(packCount: number, quantity: number, unit: SizeUnit): SizeResult {
  const info = UNITS[unit];
  if (!(quantity > 0) || !(packCount > 0)) return { ok: false, problem: 'zero', message: SIZE_MESSAGES.zero };
  if (!Number.isInteger(packCount) || packCount > MAX_PACK_COUNT) {
    return { ok: false, problem: 'too_large', message: SIZE_MESSAGES.too_large };
  }
  const net = new Decimal(quantity).times(packCount).times(info.factor).toDecimalPlaces(3).toNumber();
  if (net > MAX_NET[info.base]) return { ok: false, problem: 'too_large', message: SIZE_MESSAGES.too_large };
  if (net <= 0) return { ok: false, problem: 'zero', message: SIZE_MESSAGES.zero };
  const single = `${formatNumber(quantity)} ${info.label}`;
  return {
    ok: true,
    packCount,
    quantity,
    unit,
    netValue: net,
    netUnit: info.base,
    display: packCount > 1 ? `${packCount} × ${single}` : single,
  };
}

function fromMatch(shape: Shape, groups: (string | undefined)[], matched: string): SizeResult | null {
  const [a, b, c] = groups;
  switch (shape) {
    case 'multi':
    case 'pack': {
      const unit = unitFromAlias(c ?? '');
      return unit ? buildSize(Number(a), Number(b), unit) : null;
    }
    case 'reverse':
    case 'pack_after': {
      const unit = unitFromAlias(b ?? '');
      return unit ? buildSize(Number(c), Number(a), unit) : null;
    }
    case 'single': {
      const unit = unitFromAlias(b ?? '');
      return unit ? buildSize(1, Number(a), unit) : null;
    }
    case 'dozen': {
      const count = a ? Number(a) * 12 : /^half/.test(matched) ? 6 : 12;
      return buildSize(1, count, 'each');
    }
  }
}

/**
 * Parses a size typed into the size field. The whole text must be a size expression:
 * "2L", "2 litres", "1,5 kg", "6 x 355 mL", "355ml x 12", "6 pack 355 mL", "16 fl. oz.", "dozen".
 */
export function parseSize(input: string): SizeResult {
  const folded = prepare(input);
  if (folded === '') return { ok: false, problem: 'empty', message: SIZE_MESSAGES.empty };
  for (const { shape, source } of PATTERNS) {
    const match = new RegExp(`^${source}$`).exec(folded);
    if (match) {
      const result = fromMatch(shape, match.slice(1), match[0]);
      if (result) return result;
    }
  }
  return { ok: false, problem: 'format', message: SIZE_MESSAGES.format };
}

export interface ExtractedSize {
  size: ParsedSize;
  /** The folded text with the size expression removed. */
  rest: string;
}

/**
 * Finds a size inside a product name or listing ("Dairy Milk 2 Litres" -> 2 L, rest "dairy milk").
 * Multipacks win over single sizes; among single sizes the last one wins (sizes usually end a name).
 */
export function extractSize(text: string): ExtractedSize | null {
  const folded = prepare(text);
  for (const { shape, source } of PATTERNS) {
    const matches = [...folded.matchAll(new RegExp(source, 'g'))];
    const candidates = shape === 'single' ? matches.reverse() : matches;
    for (const match of candidates) {
      const result = fromMatch(shape, match.slice(1), match[0]);
      if (result?.ok) {
        const start = match.index;
        const rest = `${folded.slice(0, start)} ${folded.slice(start + match[0].length)}`.replace(/\s+/g, ' ').trim();
        const { ok: _ok, ...size } = result;
        return { size, rest };
      }
    }
  }
  return null;
}

/** Two sizes describe the same quantity (within 1 %: 64 fl oz = 1.89 L, 1 lb = 454 g). */
export function sizesEqual(a: { netValue: number; netUnit: NetUnit }, b: { netValue: number; netUnit: NetUnit }): boolean {
  if (a.netUnit !== b.netUnit) return false;
  return Math.abs(a.netValue - b.netValue) <= 0.01 * Math.max(a.netValue, b.netValue);
}

/** Human-readable base quantity: 2000 ml -> "2 L", 750 g -> "750 g", 12 each -> "12 ct". */
export function formatNetQuantity(netValue: number, netUnit: NetUnit): string {
  if (netUnit === 'each') return `${formatNumber(netValue)} ct`;
  if (netValue >= 1000) return `${formatNumber(netValue / 1000)} ${netUnit === 'g' ? 'kg' : 'L'}`;
  return `${formatNumber(netValue)} ${netUnit === 'g' ? 'g' : 'mL'}`;
}

export function sizeUnitLabel(unit: SizeUnit): string {
  return UNITS[unit].label;
}
