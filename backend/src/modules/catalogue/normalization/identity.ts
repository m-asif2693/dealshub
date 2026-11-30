import { extractSize } from './size';
import { foldText, tokenize } from './text';

/**
 * Normalised product identity: what the matcher compares besides barcodes and sizes.
 * Bump NORMALIZATION_VERSION whenever these rules change; the duplicate scan recomputes stored
 * identities that were built with an older version.
 */
export const NORMALIZATION_VERSION = 2;

export interface ProductIdentity {
  version: number;
  /** "President's Choice" -> "presidents choice"; null for unbranded (generic) products. */
  brandKey: string | null;
  /** Distinguishing words of the name (brand, size, filler words removed, synonyms unified). */
  tokens: string[];
  /** Variant markers that make two otherwise similar products different: "organic", "pct:2". */
  flags: string[];
}

/** Brand key: folded words joined by single spaces ("Coca-Cola®" -> "coca cola"). */
export function brandKey(brand: string | null | undefined): string | null {
  if (!brand) return null;
  const key = tokenize(foldText(brand)).join(' ');
  return key === '' ? null : key;
}

/** Variant markers recognised in product names, checked on folded text. */
const VARIANT_RULES: { flag: string; label: string; pattern: RegExp }[] = [
  { flag: 'organic', label: 'organic', pattern: /\b(?:organic|bio|biologique)\b/ },
  { flag: 'lactose_free', label: 'lactose-free', pattern: /\b(?:lactose free|sans lactose)\b/ },
  { flag: 'gluten_free', label: 'gluten-free', pattern: /\b(?:gluten free|sans gluten)\b/ },
  { flag: 'sugar_free', label: 'sugar-free / zero sugar', pattern: /\b(?:sugar free|no sugar added|zero sugar|zero|sans sucre)\b/ },
  { flag: 'diet', label: 'diet', pattern: /\bdiet\b/ },
  { flag: 'light', label: 'light', pattern: /\b(?:light|lite)\b/ },
  { flag: 'decaf', label: 'decaffeinated', pattern: /\b(?:decaf|decaffeinated)\b/ },
  { flag: 'unsweetened', label: 'unsweetened', pattern: /\bunsweetened\b/ },
  { flag: 'unsalted', label: 'unsalted', pattern: /\b(?:unsalted|no salt|salt free)\b/ },
  { flag: 'fat_free', label: 'fat-free / skim', pattern: /\b(?:fat free|non fat|nonfat|skim|skimmed)\b/ },
  { flag: 'low_fat', label: 'low-fat', pattern: /\blow fat\b/ },
  { flag: 'free_range', label: 'free-range', pattern: /\bfree range\b/ },
  { flag: 'omega_3', label: 'omega-3', pattern: /\bomega 3\b/ },
  { flag: 'halal', label: 'halal', pattern: /\bhalal\b/ },
  { flag: 'kosher', label: 'kosher', pattern: /\bkosher\b/ },
  { flag: 'plant_based', label: 'plant-based / vegan', pattern: /\b(?:vegan|plant based)\b/ },
  { flag: 'whole_grain', label: 'whole grain / whole wheat', pattern: /\b(?:whole wheat|whole grain)\b/ },
  { flag: 'boneless', label: 'boneless', pattern: /\bboneless\b/ },
  { flag: 'skinless', label: 'skinless', pattern: /\bskinless\b/ },
];

const FLAG_LABELS = new Map(VARIANT_RULES.map((rule) => [rule.flag, rule.label]));

/** "pct:2" -> "2%", "organic" -> "organic". */
export function flagLabel(flag: string): string {
  if (flag.startsWith('pct:')) return `${flag.slice(4)}%`;
  return FLAG_LABELS.get(flag) ?? flag.replace(/_/g, ' ');
}

/** Words that carry no identity (packaging, filler, French/English articles). */
const STOPWORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'in', 'with', 'for', 'by', 'or',
  'de', 'du', 'des', 'la', 'le', 'les', 'et', 'au', 'aux', 'en', 'avec', 'pour', 'sans',
  'pack', 'pk', 'pkg', 'package', 'bottle', 'bottles', 'btl', 'can', 'cans', 'jar', 'box', 'bag', 'tub', 'carton',
  'each', 'ea', 'ct', 'count', 'size', 'value', 'family', 'format', 'x',
  'litre', 'litres', 'liter', 'liters', 'ltr', 'l', 'ml', 'g', 'kg', 'lb', 'lbs', 'oz',
]);

/** Spelling variants unified before comparison. */
const SYNONYMS: Record<string, string> = {
  homogenized: 'whole',
  homogenised: 'whole',
  homo: 'whole',
  yoghurt: 'yogurt',
  yoghurts: 'yogurt',
  flavour: 'flavor',
  flavoured: 'flavored',
  colour: 'color',
  lite: 'light',
  bbq: 'barbecue',
  choc: 'chocolate',
  skimmed: 'skim',
};

/** Variant markers of a name: listed flags plus every percentage ("2% milk" -> "pct:2"). */
export function detectFlags(folded: string): string[] {
  const flags = new Set<string>();
  for (const rule of VARIANT_RULES) if (rule.pattern.test(folded)) flags.add(rule.flag);
  for (const match of folded.matchAll(/(\d+(?:\.\d+)?)%/g)) flags.add(`pct:${Number(match[1])}`);
  return [...flags].sort();
}

/** Removes the first occurrence of the brand's word sequence ("natrel 2% milk" -> "2% milk"). */
function withoutBrand(tokens: string[], key: string | null): string[] {
  if (!key) return tokens;
  const brand = key.split(' ');
  for (let start = 0; start + brand.length <= tokens.length; start += 1) {
    if (brand.every((word, offset) => tokens[start + offset] === word)) {
      return [...tokens.slice(0, start), ...tokens.slice(start + brand.length)];
    }
  }
  return tokens;
}

/**
 * Identity tokens of a product name: folded, size expression removed, brand phrase removed,
 * stopwords dropped, synonyms unified, duplicates removed, sorted. Words of the brand that appear
 * elsewhere in the name are kept ("Milk Farm Chocolate Milk" keeps "milk").
 */
export function nameTokens(name: string, key: string | null): string[] {
  const withoutSize = extractSize(name)?.rest ?? foldText(name);
  const tokens = new Set<string>();
  for (const raw of withoutBrand(tokenize(withoutSize), key)) {
    const token = SYNONYMS[raw] ?? raw;
    if (STOPWORDS.has(token)) continue;
    tokens.add(token);
  }
  return [...tokens].sort();
}

export function computeIdentity(name: string, brand: string | null | undefined): ProductIdentity {
  const key = brandKey(brand);
  return {
    version: NORMALIZATION_VERSION,
    brandKey: key,
    tokens: nameTokens(name, key),
    flags: detectFlags(foldText(name)),
  };
}

/**
 * Finds a known brand at the start of a listing name ("Natrel 2% Milk 2L" -> "natrel"), for
 * listings that do not state their brand separately. The longest known brand wins.
 */
export function detectBrandKey(name: string, knownBrandKeys: Iterable<string>): string | null {
  // Compare word sequences: brand keys are joined tokens ("e2e" is stored as "e 2 e").
  const words = tokenize(foldText(name)).join(' ');
  let best: string | null = null;
  for (const key of knownBrandKeys) {
    if ((words === key || words.startsWith(`${key} `)) && (!best || key.length > best.length)) best = key;
  }
  return best;
}

/** Words used by catalogue search (brand, name and size words, folded). */
export function searchTokens(...parts: (string | null | undefined)[]): string[] {
  const tokens = new Set<string>();
  for (const part of parts) {
    if (!part) continue;
    for (const token of tokenize(foldText(part))) tokens.add(token);
  }
  return [...tokens].sort();
}
