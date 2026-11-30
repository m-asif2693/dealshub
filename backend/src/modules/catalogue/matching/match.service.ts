import type { Types } from 'mongoose';
import { TtlCache } from '../../../utils/ttl-cache';
import type { ProductRecord } from '../../products/product.model';
import { type ProductRepository, productRepository } from '../../products/product.repository';
import { normalizeBarcode, type NormalizedBarcode } from '../normalization/gtin';
import { BrandAliasModel } from '../../brand-aliases/brand-alias.model';
import { brandKey, computeIdentity, detectBrandKey, type ProductIdentity } from '../normalization/identity';
import { extractSize, type ParsedSize, parseSize } from '../normalization/size';
import { foldText } from '../normalization/text';
import { type Comparison, compareProducts, type MatchSubject, type MatchVerdict } from './compare';

const VERDICT_RANK: Record<MatchVerdict, number> = { exact: 0, probable: 1, alternative: 2, different: 3 };

export interface RankedMatch {
  product: ProductRecord;
  comparison: Comparison;
}

/** A listing as a retailer (or a person) describes it, before it is linked to a catalogue product. */
export interface ListingInput {
  name: string;
  brand?: string | null | undefined;
  size?: string | null | undefined;
  barcode?: string | null | undefined;
  categoryId?: string | null | undefined;
}

export type MatchDecision = 'matched' | 'needs_review' | 'no_match';

export interface MatchPreview {
  input: {
    name: string;
    brand: string | null;
    /** True when the brand was recognised at the start of the name. */
    brandDetected: boolean;
    size: Pick<ParsedSize, 'display' | 'netValue' | 'netUnit'> | null;
    /** Where the size came from. */
    sizeSource: 'field' | 'name' | null;
    sizeProblem: string | null;
    barcode: NormalizedBarcode | null;
    barcodeProblem: string | null;
    identity: ProductIdentity;
  };
  /** matched: an exact match exists; needs_review: a person must decide; no_match: a new product. */
  decision: MatchDecision;
  matches: RankedMatch[];
}

export function productSubject(product: ProductRecord): MatchSubject {
  return {
    id: product._id.toString(),
    displayName: product.brand && !foldText(product.name).startsWith(foldText(product.brand)) ? `${product.brand} ${product.name}` : product.name,
    brand: product.brand,
    identity: product.identity,
    size: product.size ? { netValue: product.size.netValue, netUnit: product.size.netUnit, display: product.size.display } : null,
    soldBy: product.soldBy,
    gtins: product.barcodes.map((barcode) => barcode.gtin),
    categoryId: product.categoryId.toString(),
    attributes: product.attributes ?? {},
  };
}

/** Product matching against the catalogue (spec 5.3). */
export class MatchService {
  /**
   * Brand spellings for brand detection. Cleared whenever this process changes products, so new
   * brands are recognised at once; other API instances pick them up within the TTL.
   */
  private readonly brands = new TtlCache<Map<string, string>>(60_000);
  /** Other spellings of brands (alias key -> the alias and the catalogue brand), same lifetime. */
  private readonly aliasCache = new TtlCache<Map<string, { alias: string; brand: string }>>(60_000);

  constructor(private readonly products: ProductRepository = productRepository) {}

  /** Call after creating, editing, deleting or merging products. */
  invalidateBrandCache(): void {
    this.brands.clear();
    this.aliasCache.clear();
  }

  /**
   * Catalogue products that may be the same as `subject`, best first: exact, then probable, then
   * alternatives. Unrelated products are left out.
   */
  async findMatches(subject: MatchSubject, options: { excludeIds?: Types.ObjectId[]; limit?: number } = {}): Promise<RankedMatch[]> {
    const limit = options.limit ?? 10;
    const candidates = await this.products.findCandidates({
      brandKey: subject.identity.brandKey,
      size: subject.size,
      tokens: subject.identity.tokens,
      gtins: subject.gtins,
      excludeIds: options.excludeIds ?? [],
      limit: 50,
    });
    return candidates
      .map((product) => ({ product, comparison: compareProducts(subject, productSubject(product)) }))
      .filter((match) => match.comparison.verdict !== 'different')
      .sort((a, b) => VERDICT_RANK[a.comparison.verdict] - VERDICT_RANK[b.comparison.verdict] || b.comparison.score - a.comparison.score)
      .slice(0, limit);
  }

  /** Products that are probably the same as `subject` (exact or probable). */
  async findDuplicates(subject: MatchSubject, excludeIds: Types.ObjectId[]): Promise<RankedMatch[]> {
    const matches = await this.findMatches(subject, { excludeIds, limit: 10 });
    return matches.filter((match) => match.comparison.verdict === 'exact' || match.comparison.verdict === 'probable');
  }

  /**
   * Runs the matcher on a listing without saving anything: the brand may be recognised in the
   * name, the size read from the name, and the barcode normalised.
   */
  async preview(input: ListingInput): Promise<MatchPreview> {
    let brand = input.brand?.trim() || null;
    // The brand as written in the listing (an alias such as "PC" is read as its catalogue brand).
    let nameBrand = brand;
    let brandDetected = false;
    const aliases = await this.aliases();
    if (brand) {
      const alias = aliases.get(brandKey(brand) ?? '');
      if (alias) brand = alias.brand;
    } else {
      const spellings = await this.brandSpellings();
      const detected = detectBrandKey(input.name, [...spellings.keys(), ...aliases.keys()]);
      if (detected) {
        const alias = aliases.get(detected);
        // Shown as the catalogue spells it; brandKey() of the spelling is the detected key.
        brand = alias ? alias.brand : (spellings.get(detected) ?? detected);
        nameBrand = alias ? alias.alias : brand;
        brandDetected = true;
      }
    }

    let size: ParsedSize | null = null;
    let sizeSource: MatchPreview['input']['sizeSource'] = null;
    let sizeProblem: string | null = null;
    if (input.size) {
      const parsed = parseSize(input.size);
      if (parsed.ok) {
        const { ok: _ok, ...value } = parsed;
        size = value;
        sizeSource = 'field';
      } else sizeProblem = parsed.message;
    } else {
      const extracted = extractSize(input.name);
      if (extracted) {
        size = extracted.size;
        sizeSource = 'name';
      }
    }

    let barcode: NormalizedBarcode | null = null;
    let barcodeProblem: string | null = null;
    if (input.barcode) {
      const result = normalizeBarcode(input.barcode);
      if (result.ok) {
        const { ok: _ok, ...value } = result;
        barcode = value;
      } else barcodeProblem = result.message;
    }

    const subject: MatchSubject = {
      id: null,
      displayName: input.name,
      brand,
      identity: { ...computeIdentity(input.name, nameBrand ?? brand), brandKey: brandKey(brand) },
      size: size ? { netValue: size.netValue, netUnit: size.netUnit, display: size.display } : null,
      // A listing with a size is a package; without one we do not know how it is sold.
      soldBy: size ? 'package' : null,
      gtins: barcode ? [barcode.gtin] : [],
      categoryId: input.categoryId ?? null,
      attributes: {},
    };

    const matches = await this.findMatches(subject, { limit: 10 });
    const decision: MatchDecision = matches.some((match) => match.comparison.verdict === 'exact')
      ? 'matched'
      : matches.some((match) => match.comparison.verdict === 'probable')
        ? 'needs_review'
        : 'no_match';

    return {
      input: {
        name: input.name,
        brand,
        brandDetected,
        size: size ? { display: size.display, netValue: size.netValue, netUnit: size.netUnit } : null,
        sizeSource,
        sizeProblem,
        barcode,
        barcodeProblem,
        identity: subject.identity,
      },
      decision,
      matches,
    };
  }

  private async brandSpellings(): Promise<Map<string, string>> {
    return this.brands.getOrLoad('all', () => this.products.brandSpellings());
  }

  private async aliases(): Promise<Map<string, { alias: string; brand: string }>> {
    return this.aliasCache.getOrLoad('all', async () => {
      const rows = await BrandAliasModel.find({}).lean<{ aliasKey: string; alias: string; brand: string }[]>().exec();
      return new Map(rows.map((row) => [row.aliasKey, { alias: row.alias, brand: row.brand }]));
    });
  }
}

export const matchService = new MatchService();
