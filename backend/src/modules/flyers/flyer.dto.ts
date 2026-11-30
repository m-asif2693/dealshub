import type { CurrencyCode } from '../../utils/money';
import type { DealScope, DealStatus } from '../deals/deal-rules';
import { placeLabel } from '../deals/deal.dto';
import type { LocationContext } from '../locations/location.types';
import { getStorage, thumbnailKey } from '../media/storage';
import { logoUrl } from '../retailers/retailer.dto';
import type { RetailerRecord } from '../retailers/retailer.model';
import type { SourceRecord } from '../sources/source.model';
import { storePath } from '../stores/store.dto';
import type { StoreRecord } from '../stores/store.model';
import { type FlyerAction, type FlyerStatus, type FlyerTiming, historicalAccessAllowed, viewerAllowed } from './flyer-rules';
import type { FlyerPage, FlyerRecord } from './flyer.model';

type Ref = { id: string; name: string };

export interface FlyerPageDto {
  id: string;
  /** 1-based page number. */
  number: number;
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
}

/** A published flyer on the public site (spec 11.2). Pages only where the source permits redistribution. */
export interface FlyerDto {
  id: string;
  slug: string;
  title: string;
  /** Site path of the flyer page in the requested city. */
  path: string;
  timing: FlyerTiming;
  startDate: string;
  expiryDate: string;
  startsAt: string;
  expiresAt: string;
  timezone: string;
  currencyCode: CurrencyCode;
  scope: DealScope;
  /** Where the flyer applies, in words: a store name, or "All FreshCo stores in Toronto". */
  placeLabel: string;
  retailer: { id: string; slug: string; name: string; logoUrl: string | null };
  store: { id: string; slug: string; name: string; path: string } | null;
  /** The original flyer at the retailer: always linked. */
  flyerUrl: string;
  /** An authorised document (e.g. a PDF), only where the source permits it. */
  documentUrl: string | null;
  lastVerifiedAt: string | null;
  viewer: { allowed: boolean; pageCount: number };
  /** The first page, for listings (viewer allowed only). */
  cover: FlyerPageDto | null;
}

export interface FlyerDetailDto extends FlyerDto {
  pages: FlyerPageDto[];
}

export interface AdminFlyerPageDto extends FlyerPageDto {
  bytes: number;
  uploadedAt: string;
}

export interface AdminFlyerDto {
  id: string;
  slug: string;
  title: string;
  status: FlyerStatus;
  timing: FlyerTiming;
  availableActions: FlyerAction[];
  retailer: { id: string; name: string; countryCode: string; enabled: boolean; archived: boolean };
  scope: DealScope;
  store: { id: string; name: string; enabled: boolean; archived: boolean } | null;
  region: Ref | null;
  cities: Ref[];
  timezone: string;
  flyerUrl: string;
  documentUrl: string | null;
  startDate: string;
  expiryDate: string;
  startsAt: string;
  expiresAt: string;
  currencyCode: CurrencyCode;
  source: {
    id: string;
    name: string;
    collectionMethod: string;
    permissionStatus: string;
    redistributionAllowed: boolean;
    historicalAccessAllowed: boolean;
  } | null;
  externalId: string | null;
  syncRunId: string | null;
  pages: AdminFlyerPageDto[];
  /** Pages may be uploaded and shown. */
  viewerAllowed: boolean;
  /** Why not (empty when allowed). */
  viewerProblems: string[];
  /** The flyer stays listed after it ends. */
  historicalAccess: boolean;
  dealCounts: Partial<Record<DealStatus, number>>;
  statusHistory: { status: FlyerStatus; at: string; by: Ref | null; note: string | null }[];
  publishedAt: string | null;
  lastVerifiedAt: string | null;
  verifiedBy: Ref | null;
  notes: string | null;
  publiclyVisible: boolean;
  hiddenReasons: string[];
  /** The flyer page in the first launched city it covers. */
  publicPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export function flyerPagePath(location: { country: { slug: string }; region: { slug: string }; city: { slug: string } }, slug: string): string {
  return `/${location.country.slug}/${location.region.slug}/${location.city.slug}/flyers/${slug}`;
}

export function toFlyerPageDto(page: FlyerPage, index: number): FlyerPageDto {
  const storage = getStorage();
  return {
    id: page._id.toString(),
    number: index + 1,
    url: storage.publicUrl(page.key),
    thumbnailUrl: storage.publicUrl(thumbnailKey(page.key)),
    width: page.width,
    height: page.height,
    thumbnailWidth: page.thumbnailWidth,
    thumbnailHeight: page.thumbnailHeight,
  };
}

export function toFlyerDto(
  flyer: FlyerRecord,
  timing: FlyerTiming,
  retailer: RetailerRecord,
  store: StoreRecord | null,
  source: SourceRecord | null,
  location: LocationContext,
): FlyerDto {
  const allowed = viewerAllowed(source?.permission ?? null);
  const firstPage = flyer.pages[0];
  return {
    id: flyer._id.toString(),
    slug: flyer.slug,
    title: flyer.title,
    path: flyerPagePath(location, flyer.slug),
    timing,
    startDate: flyer.startDate,
    expiryDate: flyer.expiryDate,
    startsAt: flyer.startsAt.toISOString(),
    expiresAt: flyer.expiresAt.toISOString(),
    timezone: flyer.timezone,
    currencyCode: flyer.currencyCode,
    scope: flyer.scope,
    placeLabel: placeLabel(flyer.scope, retailer, store, location),
    retailer: { id: retailer._id.toString(), slug: retailer.slug, name: retailer.name, logoUrl: logoUrl(retailer) },
    store: store ? { id: store._id.toString(), slug: store.slug, name: store.name, path: storePath(location.country.slug, location.region.slug, location.city.slug, store.slug) } : null,
    flyerUrl: flyer.flyerUrl,
    documentUrl: allowed ? flyer.documentUrl : null,
    lastVerifiedAt: flyer.lastVerifiedAt?.toISOString() ?? null,
    viewer: { allowed, pageCount: allowed ? flyer.pages.length : 0 },
    cover: allowed && firstPage ? toFlyerPageDto(firstPage, 0) : null,
  };
}

export function toFlyerDetailDto(base: FlyerDto, flyer: FlyerRecord): FlyerDetailDto {
  return { ...base, pages: base.viewer.allowed ? flyer.pages.map(toFlyerPageDto) : [] };
}

export function sourcePermissionSummary(source: SourceRecord | null): AdminFlyerDto['source'] {
  if (!source) return null;
  return {
    id: source._id.toString(),
    name: source.name,
    collectionMethod: source.collectionMethod,
    permissionStatus: source.permission.status,
    redistributionAllowed: source.permission.redistributionAllowed,
    historicalAccessAllowed: historicalAccessAllowed(source.permission),
  };
}

/** Fields recorded in the audit log for flyer changes. */
export function flyerAuditSnapshot(flyer: FlyerRecord): Record<string, unknown> {
  return {
    name: flyer.title,
    status: flyer.status,
    retailerId: flyer.retailerId.toString(),
    scope: flyer.scope,
    storeId: flyer.storeId?.toString() ?? null,
    regionId: flyer.regionId?.toString() ?? null,
    cityIds: flyer.scope === 'city' ? flyer.cityIds.map((id) => id.toString()) : undefined,
    flyerUrl: flyer.flyerUrl,
    documentUrl: flyer.documentUrl,
    startDate: flyer.startDate,
    expiryDate: flyer.expiryDate,
    sourceId: flyer.sourceId?.toString() ?? null,
    pageCount: flyer.pages.length,
    notes: flyer.notes,
  };
}
