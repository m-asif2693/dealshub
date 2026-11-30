import type { CurrencyCode } from '../../utils/money';
import type { LocationContext } from '../locations/location.types';
import type { ProductSummaryDto } from '../products/product.dto';
import type { StoreRecord } from '../stores/store.model';
import { storePath } from '../stores/store.dto';
import type { RetailerRecord } from '../retailers/retailer.model';
import { logoUrl } from '../retailers/retailer.dto';
import {
  type DealAction,
  type DealScope,
  type DealStatus,
  type PriceUnit,
  type PromotionType,
  type UnitPrice,
  unitPrice,
} from './deal-rules';
import type { DealRecord } from './deal.model';

/** A live offer as shown on the public site (deal cards, product offers, search results). */
export interface DealDto {
  id: string;
  promotionType: PromotionType;
  priceUnit: PriceUnit;
  currencyCode: CurrencyCode;
  regularPriceMinor: number | null;
  /** As advertised (the total for "2 for $5"). */
  salePriceMinor: number;
  multiBuyQuantity: number | null;
  /** Price of one item (or kg/lb). */
  effectivePriceMinor: number;
  discountPercentage: number | null;
  savingsMinor: number | null;
  unitPrice: UnitPrice | null;
  title: string | null;
  description: string | null;
  conditions: string | null;
  startDate: string | null;
  expiryDate: string | null;
  startsAt: string | null;
  expiresAt: string | null;
  timezone: string;
  lastVerifiedAt: string | null;
  scope: DealScope;
  /** Where the price applies, in words: a store name, or "All No Frills stores in Toronto". */
  placeLabel: string;
  product: ProductSummaryDto;
  retailer: { id: string; slug: string; name: string; logoUrl: string | null };
  store: { id: string; slug: string; name: string; path: string } | null;
}

export function placeLabel(scope: DealScope, retailer: RetailerRecord, store: StoreRecord | null, location: LocationContext): string {
  switch (scope) {
    case 'store':
      return store?.name ?? retailer.name;
    case 'city':
      return `All ${retailer.name} stores in ${location.city.name}`;
    case 'region':
      return `${retailer.name} stores in ${location.region.name}`;
    case 'national':
      return `${retailer.name} stores across ${location.country.name}`;
  }
}

export function toDealDto(
  deal: DealRecord,
  product: ProductSummaryDto,
  size: { netValue: number; netUnit: 'g' | 'ml' | 'each' } | null,
  retailer: RetailerRecord,
  store: StoreRecord | null,
  location: LocationContext,
): DealDto {
  return {
    id: deal._id.toString(),
    promotionType: deal.promotionType,
    priceUnit: deal.priceUnit,
    currencyCode: deal.currencyCode,
    regularPriceMinor: deal.regularPriceMinor,
    salePriceMinor: deal.salePriceMinor,
    multiBuyQuantity: deal.multiBuyQuantity,
    effectivePriceMinor: deal.effectivePriceMinor,
    discountPercentage: deal.discountPercentage,
    savingsMinor: deal.savingsMinor,
    unitPrice: unitPrice(deal.effectivePriceMinor, deal.priceUnit, size),
    title: deal.title,
    description: deal.description,
    conditions: deal.conditions,
    startDate: deal.startDate,
    expiryDate: deal.expiryDate,
    startsAt: deal.startsAt ? deal.startsAt.toISOString() : null,
    expiresAt: deal.expiresAt ? deal.expiresAt.toISOString() : null,
    timezone: deal.timezone,
    lastVerifiedAt: deal.lastVerifiedAt ? deal.lastVerifiedAt.toISOString() : null,
    scope: deal.scope,
    placeLabel: placeLabel(deal.scope, retailer, store, location),
    product,
    retailer: { id: retailer._id.toString(), slug: retailer.slug, name: retailer.name, logoUrl: logoUrl(retailer) },
    store: store
      ? {
          id: store._id.toString(),
          slug: store.slug,
          name: store.name,
          path: storePath(location.country.slug, location.region.slug, location.city.slug, store.slug),
        }
      : null,
  };
}

type Ref = { id: string; name: string };

export interface AdminDealDto {
  id: string;
  status: DealStatus;
  /** What the current user's permissions aside, the status allows. */
  availableActions: DealAction[];
  product: { id: string; displayName: string; slug: string; size: string | null; soldBy: string; visible: boolean };
  retailer: { id: string; name: string; countryCode: string; enabled: boolean; archived: boolean };
  store: { id: string; name: string; enabled: boolean; archived: boolean } | null;
  scope: DealScope;
  region: Ref | null;
  cities: Ref[];
  currencyCode: CurrencyCode;
  timezone: string;
  promotionType: PromotionType;
  priceUnit: PriceUnit;
  regularPriceMinor: number | null;
  salePriceMinor: number;
  multiBuyQuantity: number | null;
  effectivePriceMinor: number;
  discountPercentage: number | null;
  savingsMinor: number | null;
  unitPrice: UnitPrice | null;
  title: string | null;
  description: string | null;
  conditions: string | null;
  startDate: string | null;
  expiryDate: string | null;
  startsAt: string | null;
  expiresAt: string | null;
  /** Started and not ended (whatever the status). */
  running: boolean;
  source: {
    type: string;
    sourceId: string | null;
    sourceName: string | null;
    syncRunId: string | null;
    externalId: string | null;
    sourceUrl: string | null;
    note: string | null;
    /** The flyer the offer was taken from. */
    flyer: { id: string; title: string; startDate: string; expiryDate: string; page: number | null } | null;
  };
  lastVerifiedAt: string | null;
  verifiedBy: Ref | null;
  publishedAt: string | null;
  rejectionReason: string | null;
  statusHistory: { status: DealStatus; at: string; by: Ref | null; note: string | null }[];
  publiclyVisible: boolean;
  hiddenReasons: string[];
  /** The product page (with this offer) in the first launched city it covers. */
  publicPath: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Fields recorded in the audit log for deal changes. */
export function dealAuditSnapshot(deal: DealRecord, productName: string): Record<string, unknown> {
  return {
    name: productName,
    status: deal.status,
    scope: deal.scope,
    storeId: deal.storeId ? deal.storeId.toString() : null,
    regionId: deal.regionId ? deal.regionId.toString() : null,
    promotionType: deal.promotionType,
    priceUnit: deal.priceUnit,
    regularPriceMinor: deal.regularPriceMinor,
    salePriceMinor: deal.salePriceMinor,
    multiBuyQuantity: deal.multiBuyQuantity,
    discountPercentage: deal.discountPercentage,
    currencyCode: deal.currencyCode,
    title: deal.title,
    conditions: deal.conditions,
    startDate: deal.startDate,
    expiryDate: deal.expiryDate,
    sourceUrl: deal.source.sourceUrl,
    flyerId: deal.source.flyerId ? deal.source.flyerId.toString() : null,
    flyerPage: deal.source.flyerPage ?? null,
    lastVerifiedAt: deal.lastVerifiedAt ? deal.lastVerifiedAt.toISOString() : null,
  };
}
