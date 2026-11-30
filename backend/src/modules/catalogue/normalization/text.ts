/**
 * Text folding shared by every catalogue normaliser. The rules are mirrored by the collectors
 * (scrapers/normalizers/text.py) and pinned by contracts/normalization/vectors.json.
 */

const COMBINING_MARKS = /[\u0300-\u036f]/g;

/**
 * Lowercase ASCII form of product text: accents removed ("Crème" -> "creme"), "&" -> "and",
 * "×" -> "x", trademark signs and apostrophes dropped ("President's" -> "presidents"), periods
 * after letters dropped ("fl. oz." -> "fl oz", "M.F." -> "mf"), French decimal commas turned into
 * points ("3,25" -> "3.25"), every other symbol replaced by a space.
 */
export function foldText(input: string): string {
  return input
    .replace(/[\u2122\u00ae\u00a9]/g, ' ') // before NFKD, which would turn "™" into "TM"
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(/[\u00d7\u2715\u2716]/g, ' x ')
    .replace(/&/g, ' and ')
    .replace(/['\u2018\u2019`\u00b4]/g, '')
    .replace(/([a-z])\./g, '$1 ')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^a-z0-9%.]+/g, ' ')
    .replace(/\.(?!\d)|(?<!\d)\./g, ' ')
    .replace(/(\d)\s+%/g, '$1%')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Words and numbers of folded text: "natrel 2% milk 2l" -> ["natrel", "2%", "milk", "2", "l"].
 * Percentages stay attached to their number; decimals keep their point.
 */
export function tokenize(folded: string): string[] {
  return folded.match(/\d+(?:\.\d+)?%?|[a-z]+/g) ?? [];
}

/** Formats a quantity without float noise: 2 -> "2", 1.5 -> "1.5", 0.3333 -> "0.333". */
export function formatNumber(value: number, maxDecimals = 3): string {
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(value * factor) / factor;
  return String(rounded);
}
