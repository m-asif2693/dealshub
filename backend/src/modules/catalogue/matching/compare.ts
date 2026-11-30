import { flagLabel, type ProductIdentity } from '../normalization/identity';
import { type NetUnit, sizesEqual } from '../normalization/size';

/**
 * Product matching rules (spec 5.3). Pure functions: given two product descriptions, decide
 * whether they are the same product, possibly the same (needs a person), a similar alternative,
 * or unrelated — and say why.
 *
 *  - Same barcode                                         -> exact (barcode)
 *  - Anything that rules identity out (different brand, size, variant, percentage, attribute
 *    value, selling method)                               -> alternative / different, never exact
 *  - Same brand, same size, identical normalised name     -> exact (normalised identity)
 *  - Otherwise, score >= REVIEW_THRESHOLD                  -> probable: a person decides
 */

export type SoldByKind = 'package' | 'weight' | 'each';

export interface MatchSubject {
  /** Catalogue product id, or null for an incoming listing. */
  id: string | null;
  displayName: string;
  brand: string | null;
  identity: ProductIdentity;
  size: { netValue: number; netUnit: NetUnit; display: string } | null;
  /** null when unknown (e.g. a listing without a size). */
  soldBy: SoldByKind | null;
  gtins: string[];
  /** Top-level category id, when known. */
  categoryId: string | null;
  attributes: Record<string, string>;
}

export type MatchVerdict = 'exact' | 'probable' | 'alternative' | 'different';
export type MatchMethod = 'barcode' | 'normalized_identity' | 'similarity';

export interface Comparison {
  verdict: MatchVerdict;
  method: MatchMethod;
  /** 0-1, two decimals. */
  score: number;
  /** Share of matching name words, 0-1. */
  nameSimilarity: number;
  /** What agrees. */
  reasons: string[];
  /** What differs without ruling a match out. */
  differences: string[];
  /** What rules out an exact match. */
  conflicts: string[];
}

/** Matches at or above this score go to a person for review. */
export const REVIEW_THRESHOLD = 0.6;
/** Products this similar but with conflicting details are offered as alternatives. */
export const ALTERNATIVE_THRESHOLD = 0.4;

const SOLD_BY_LABELS: Record<SoldByKind, string> = { package: 'by package', weight: 'by weight', each: 'by the piece' };

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** "eggs" ~ "egg", "tomatoes" ~ "tomato", "berries" ~ "berry". */
function singular(token: string): string {
  if (token.length > 4 && /(?:o|ch|sh|x|ss)es$/.test(token)) return token.slice(0, -2);
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith('s') && !/(?:ss|us|is)$/.test(token)) return token.slice(0, -1);
  return token;
}

/** True when a and b differ by at most one insertion, deletion or substitution. */
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;
    if (a.length > b.length) i += 1;
    else if (b.length > a.length) j += 1;
    else {
      i += 1;
      j += 1;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Words are equivalent when equal, singular/plural of each other, or (5+ letters) one typo apart. */
export function tokensEquivalent(a: string, b: string): boolean {
  if (a === b) return true;
  if (!/^[a-z]+$/.test(a) || !/^[a-z]+$/.test(b)) return false;
  if (singular(a) === singular(b)) return true;
  return Math.min(a.length, b.length) >= 5 && withinOneEdit(a, b);
}

/** Dice coefficient over name words, exact matches first, then equivalent ones. */
export function tokenSimilarity(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 && b.length === 0) return 1;
  if (a.length === 0 || b.length === 0) return 0;
  const remainingA = [...a];
  const remainingB = [...b];
  let matches = 0;
  for (const pass of [(x: string, y: string) => x === y, tokensEquivalent]) {
    for (let i = remainingA.length - 1; i >= 0; i -= 1) {
      const index = remainingB.findIndex((other) => pass(remainingA[i]!, other));
      if (index >= 0) {
        matches += 1;
        remainingA.splice(i, 1);
        remainingB.splice(index, 1);
      }
    }
  }
  return (2 * matches) / (a.length + b.length);
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function normalizeValue(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Compares two products and explains the verdict. Symmetric except for wording order. */
export function compareProducts(a: MatchSubject, b: MatchSubject): Comparison {
  const reasons: string[] = [];
  const differences: string[] = [];
  const conflicts: string[] = [];
  let factor = 1;

  const sharedGtin = a.gtins.find((gtin) => b.gtins.includes(gtin)) ?? null;
  if (sharedGtin) reasons.push(`Same barcode (${sharedGtin.replace(/^0+(?=\d{12})/, '')})`);
  else if (a.gtins.length > 0 && b.gtins.length > 0) {
    differences.push('Different barcodes');
    factor *= 0.85;
  }

  // Brand
  const brandA = a.identity.brandKey;
  const brandB = b.identity.brandKey;
  let sameBrand = false;
  if (brandA && brandB) {
    if (brandA === brandB) {
      sameBrand = true;
      reasons.push(`Same brand (${a.brand ?? brandA})`);
    } else conflicts.push(`Different brands (${a.brand ?? brandA} vs ${b.brand ?? brandB})`);
  } else if (brandA || brandB) {
    differences.push(`Only one has a brand (${a.brand ?? b.brand ?? brandA ?? brandB})`);
    factor *= 0.85;
  } else {
    sameBrand = true; // both generic
  }

  // How it is sold, and its size
  let sameSize = false;
  if (a.soldBy && b.soldBy && a.soldBy !== b.soldBy) {
    conflicts.push(`Sold differently (${SOLD_BY_LABELS[a.soldBy]} vs ${SOLD_BY_LABELS[b.soldBy]})`);
  } else if (a.size && b.size) {
    if (sizesEqual(a.size, b.size)) {
      sameSize = true;
      reasons.push(a.size.display === b.size.display ? `Same size (${a.size.display})` : `Same size (${a.size.display} = ${b.size.display})`);
    } else conflicts.push(`Different sizes (${a.size.display} vs ${b.size.display})`);
  } else if (a.size || b.size) {
    differences.push(`Only one has a package size (${a.size?.display ?? b.size?.display})`);
    factor *= 0.85;
  } else {
    sameSize = true; // both sold by weight or by the piece
  }

  // Variants ("organic", "lactose-free") and percentages ("2%")
  const flagsA = new Set(a.identity.flags);
  const flagsB = new Set(b.identity.flags);
  const variants = (flags: Set<string>) => [...flags].filter((flag) => !flag.startsWith('pct:'));
  for (const flag of variants(flagsA)) if (!flagsB.has(flag)) conflicts.push(`${capitalize(flagLabel(flag))}: only "${a.displayName}"`);
  for (const flag of variants(flagsB)) if (!flagsA.has(flag)) conflicts.push(`${capitalize(flagLabel(flag))}: only "${b.displayName}"`);
  const percentA = [...flagsA].filter((flag) => flag.startsWith('pct:')).sort();
  const percentB = [...flagsB].filter((flag) => flag.startsWith('pct:')).sort();
  if (percentA.length > 0 && percentB.length > 0) {
    if (percentA.join() !== percentB.join()) {
      conflicts.push(`Different percentages (${percentA.map(flagLabel).join(', ')} vs ${percentB.map(flagLabel).join(', ')})`);
    }
  } else if (percentA.length > 0 || percentB.length > 0) {
    differences.push(`Percentage in one name only (${[...percentA, ...percentB].map(flagLabel).join(', ')})`);
    factor *= 0.9;
  }

  // Recorded attributes
  const keys = new Set([...Object.keys(a.attributes), ...Object.keys(b.attributes)]);
  for (const key of [...keys].sort()) {
    const valueA = a.attributes[key];
    const valueB = b.attributes[key];
    if (valueA !== undefined && valueB !== undefined) {
      if (normalizeValue(valueA) !== normalizeValue(valueB)) conflicts.push(`Different ${key.replace(/_/g, ' ')} (${valueA} vs ${valueB})`);
    } else {
      differences.push(`"${key.replace(/_/g, ' ')}" recorded for one product only`);
      factor *= 0.95;
    }
  }

  // Category
  if (a.categoryId && b.categoryId && a.categoryId !== b.categoryId) {
    differences.push('Different categories');
    factor *= 0.9;
  }

  // Name
  const nameSimilarity = round2(tokenSimilarity(a.identity.tokens, b.identity.tokens));
  if (nameSimilarity === 1) reasons.push('Same name after normalisation');
  else if (nameSimilarity >= 0.5) reasons.push(`Similar names (${Math.round(nameSimilarity * 100)}% word overlap)`);
  else differences.push(`Different names (${Math.round(nameSimilarity * 100)}% word overlap)`);

  if (sharedGtin) {
    // A barcode identifies one trade item: anything else that differs is a data error to fix.
    return { verdict: 'exact', method: 'barcode', score: 1, nameSimilarity, reasons, differences: [...differences, ...conflicts], conflicts: [] };
  }

  const score = round2(nameSimilarity * factor);
  if (conflicts.length > 0) {
    return { verdict: nameSimilarity >= ALTERNATIVE_THRESHOLD ? 'alternative' : 'different', method: 'similarity', score, nameSimilarity, reasons, differences, conflicts };
  }
  if (sameBrand && sameSize && nameSimilarity === 1 && differences.length === 0) {
    return { verdict: 'exact', method: 'normalized_identity', score: Math.min(score, 0.95), nameSimilarity, reasons, differences, conflicts };
  }
  let verdict: MatchVerdict = 'different';
  if (score >= REVIEW_THRESHOLD) verdict = 'probable';
  else if (nameSimilarity >= ALTERNATIVE_THRESHOLD) verdict = 'alternative';
  return { verdict, method: 'similarity', score, nameSimilarity, reasons, differences, conflicts };
}
