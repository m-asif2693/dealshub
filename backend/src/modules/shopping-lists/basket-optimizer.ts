/**
 * The cheapest shopping basket (spec 17). Pure functions, unit-tested.
 *
 * Rules (17.4): only current verified offers for everyone (no member prices) are used; an item is
 * priced only for its exact catalogue product (alternatives are never substituted); quantities are
 * applied with unit conversion only between kg and lb; a multi-buy price applies to full bundles,
 * and the rest of the quantity needs the stated regular price; missing prices are never treated as
 * free, and a basket is complete only when every item has a price. Amounts are in minor units.
 */

export type ItemUnit = 'item' | 'kg' | 'lb';

export interface BasketItem {
  id: string;
  /** null for custom items (not in the catalogue): never priced. */
  productId: string | null;
  name: string;
  quantity: number;
  /** null for custom items. */
  unit: ItemUnit | null;
}

export interface BasketOffer {
  dealId: string;
  productId: string;
  retailerId: string;
  /** null: the retailer's offer for all its stores in the area. */
  storeId: string | null;
  promotionType: 'sale' | 'multi_buy' | 'member_price';
  priceUnit: ItemUnit;
  salePriceMinor: number;
  multiBuyQuantity: number | null;
  regularPriceMinor: number | null;
}

export interface BasketStore {
  id: string;
  retailerId: string;
}

export interface LinePrice {
  itemId: string;
  dealId: string;
  costMinor: number;
  /** What the same quantity costs at the stated regular price, when known. */
  regularCostMinor: number | null;
}

export const KG_PER_LB = 0.45359237;

/** What `item` costs with `offer`, or null when the offer cannot price it. */
export function lineCost(item: BasketItem, offer: BasketOffer): Omit<LinePrice, 'itemId'> | null {
  if (!item.unit || item.productId !== offer.productId || offer.promotionType === 'member_price') return null;
  if (!(item.quantity > 0)) return null;
  if (offer.priceUnit === 'item') {
    if (item.unit !== 'item' || !Number.isInteger(item.quantity)) return null;
    const regular = offer.regularPriceMinor;
    if (offer.promotionType === 'multi_buy') {
      const bundle = offer.multiBuyQuantity ?? 0;
      if (bundle < 2) return null;
      const bundles = Math.floor(item.quantity / bundle);
      const rest = item.quantity - bundles * bundle;
      if (rest > 0 && regular === null) return null;
      return {
        dealId: offer.dealId,
        costMinor: bundles * offer.salePriceMinor + rest * (regular ?? 0),
        regularCostMinor: regular === null ? null : item.quantity * regular,
      };
    }
    return { dealId: offer.dealId, costMinor: item.quantity * offer.salePriceMinor, regularCostMinor: regular === null ? null : item.quantity * regular };
  }
  if (item.unit === 'item') return null;
  const quantity = item.unit === offer.priceUnit ? item.quantity : item.unit === 'kg' ? item.quantity / KG_PER_LB : item.quantity * KG_PER_LB;
  return {
    dealId: offer.dealId,
    costMinor: Math.round(quantity * offer.salePriceMinor),
    regularCostMinor: offer.regularPriceMinor === null ? null : Math.round(quantity * offer.regularPriceMinor),
  };
}

export function offerAppliesAt(offer: BasketOffer, store: BasketStore): boolean {
  return offer.storeId === store.id || (offer.storeId === null && offer.retailerId === store.retailerId);
}

/** The cheapest price of each item among `offers` (undefined: no price). */
export function cheapestLines(items: BasketItem[], offers: BasketOffer[]): Map<string, LinePrice> {
  const byProduct = new Map<string, BasketOffer[]>();
  for (const offer of offers) byProduct.set(offer.productId, [...(byProduct.get(offer.productId) ?? []), offer]);
  const lines = new Map<string, LinePrice>();
  for (const item of items) {
    if (!item.productId) continue;
    for (const offer of byProduct.get(item.productId) ?? []) {
      const cost = lineCost(item, offer);
      if (!cost) continue;
      const current = lines.get(item.id);
      if (!current || cost.costMinor < current.costMinor || (cost.costMinor === current.costMinor && cost.dealId < current.dealId)) {
        lines.set(item.id, { itemId: item.id, ...cost });
      }
    }
  }
  return lines;
}

export interface StoreBasket {
  /** Stores with exactly the same prices for this list (a retailer's area-wide offers). */
  storeIds: string[];
  retailerId: string;
  lines: LinePrice[];
  missingItemIds: string[];
  totalMinor: number;
  /** Regular price minus the price paid, over the lines whose regular price is known. */
  savingsMinor: number;
  complete: boolean;
}

function summarise(items: BasketItem[], lines: Map<string, LinePrice>): Pick<StoreBasket, 'lines' | 'missingItemIds' | 'totalMinor' | 'savingsMinor' | 'complete'> {
  const priced = items.filter((item) => lines.has(item.id)).map((item) => lines.get(item.id)!);
  return {
    lines: priced,
    missingItemIds: items.filter((item) => !lines.has(item.id)).map((item) => item.id),
    totalMinor: priced.reduce((sum, line) => sum + line.costMinor, 0),
    savingsMinor: priced.reduce((sum, line) => sum + (line.regularCostMinor !== null && line.regularCostMinor > line.costMinor ? line.regularCostMinor - line.costMinor : 0), 0),
    complete: priced.length === items.length,
  };
}

function byCoverageThenTotal(a: { lines: unknown[]; totalMinor: number }, b: { lines: unknown[]; totalMinor: number }): number {
  return b.lines.length - a.lines.length || a.totalMinor - b.totalMinor;
}

/** The basket at each store (17.1), stores with identical prices grouped, best coverage then cheapest first. */
export function singleStoreBaskets(items: BasketItem[], offers: BasketOffer[], stores: BasketStore[]): StoreBasket[] {
  const groups = new Map<string, StoreBasket>();
  for (const store of stores) {
    const lines = cheapestLines(items, offers.filter((offer) => offerAppliesAt(offer, store)));
    if (lines.size === 0) continue;
    const signature = `${store.retailerId}|${[...lines.values()].map((line) => `${line.itemId}:${line.dealId}:${line.costMinor}`).sort().join(',')}`;
    const existing = groups.get(signature);
    if (existing) {
      existing.storeIds.push(store.id);
      continue;
    }
    groups.set(signature, { storeIds: [store.id], retailerId: store.retailerId, ...summarise(items, lines) });
  }
  return [...groups.values()].sort(byCoverageThenTotal);
}

export interface PlanLine extends LinePrice {
  /** The store group (index into the single-store baskets) the item is bought at. */
  basketIndex: number;
}

export interface BasketPlan {
  /** Indices into the single-store baskets, one per store visited. */
  basketIndices: number[];
  lines: PlanLine[];
  missingItemIds: string[];
  totalMinor: number;
  savingsMinor: number;
  complete: boolean;
  /** Share of the list's items with a price (0–100). */
  coveragePercent: number;
}

export interface PlanOptions {
  /** 1 = single-store preference. */
  maxStores: number;
  /** Only stores among these (empty: any). */
  preferredStoreIds: string[];
  /** Plans below this share of priced items are not recommended (0–100). */
  minCoveragePercent: number;
}

/** Store groups considered for combinations (best coverage, then cheapest). */
const MAX_CANDIDATES = 25;
export const MAX_STORES_PER_PLAN = 4;

function planFor(items: BasketItem[], baskets: StoreBasket[], indices: number[]): BasketPlan {
  const chosen = new Map<string, PlanLine>();
  for (const index of indices) {
    for (const line of baskets[index]!.lines) {
      const current = chosen.get(line.itemId);
      if (!current || line.costMinor < current.costMinor) chosen.set(line.itemId, { ...line, basketIndex: index });
    }
  }
  const summary = summarise(items, chosen);
  // Drop stores that ended up supplying nothing (another store was cheaper for all their items).
  const used = indices.filter((index) => [...chosen.values()].some((line) => line.basketIndex === index));
  return {
    basketIndices: used,
    lines: summary.lines as PlanLine[],
    missingItemIds: summary.missingItemIds,
    totalMinor: summary.totalMinor,
    savingsMinor: summary.savingsMinor,
    complete: summary.complete,
    coveragePercent: items.length === 0 ? 0 : Math.floor((summary.lines.length / items.length) * 100),
  };
}

function* combinations(count: number, size: number, start = 0, prefix: number[] = []): Generator<number[]> {
  if (prefix.length === size) {
    yield prefix;
    return;
  }
  for (let index = start; index < count; index += 1) yield* combinations(count, size, index + 1, [...prefix, index]);
}

/**
 * The best basket visiting at most `stores` store groups (17.2): the most items priced, then the
 * lowest total. Returns null when no store prices anything.
 */
export function bestPlan(items: BasketItem[], baskets: StoreBasket[], stores: number, candidates: number[]): BasketPlan | null {
  let best: BasketPlan | null = null;
  for (let size = 1; size <= Math.min(stores, candidates.length); size += 1) {
    for (const combination of combinations(candidates.length, size)) {
      const plan = planFor(items, baskets, combination.map((position) => candidates[position]!));
      if (!best || byCoverageThenTotal(plan, best) < 0 || (plan.lines.length === best.lines.length && plan.totalMinor === best.totalMinor && plan.basketIndices.length < best.basketIndices.length)) {
        best = plan;
      }
    }
  }
  return best;
}

export interface BasketResult {
  baskets: StoreBasket[];
  /** The recommended plan within the options, or null. */
  plan: BasketPlan | null;
  /** The best plan for 1, 2, … `maxStores` stores: the saving of visiting more stores (17.3). */
  tradeOffs: { stores: number; plan: BasketPlan }[];
  /** No plan reaches the minimum coverage. */
  belowMinimumCoverage: boolean;
}

export function optimizeBasket(items: BasketItem[], offers: BasketOffer[], stores: BasketStore[], options: PlanOptions): BasketResult {
  const baskets = singleStoreBaskets(items, offers, stores);
  const preferred = new Set(options.preferredStoreIds);
  const candidates = baskets
    .map((basket, index) => ({ basket, index }))
    .filter(({ basket }) => preferred.size === 0 || basket.storeIds.some((id) => preferred.has(id)))
    .slice(0, MAX_CANDIDATES)
    .map(({ index }) => index);
  const maxStores = Math.max(1, Math.min(MAX_STORES_PER_PLAN, options.maxStores));
  const tradeOffs: BasketResult['tradeOffs'] = [];
  for (let count = 1; count <= maxStores; count += 1) {
    const plan = bestPlan(items, baskets, count, candidates);
    if (!plan) break;
    const previous = tradeOffs.at(-1)?.plan;
    // More stores only when it prices more items or costs less.
    if (previous && plan.lines.length === previous.lines.length && plan.totalMinor >= previous.totalMinor) break;
    tradeOffs.push({ stores: plan.basketIndices.length, plan });
  }
  const meeting = tradeOffs.filter(({ plan }) => plan.coveragePercent >= options.minCoveragePercent);
  const plan = meeting.at(-1)?.plan ?? null;
  return { baskets, plan, tradeOffs, belowMinimumCoverage: tradeOffs.length > 0 && meeting.length === 0 };
}
