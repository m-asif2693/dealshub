/** Mirrors the weekly flyer DTOs of the API (backend/src/modules/flyers/flyer.dto.ts). */
import type { DealScope, DealStatus } from "./deals";
import type { CurrencyCode } from "./location";

export type FlyerStatus = "draft" | "published" | "withdrawn";
export type FlyerTiming = "upcoming" | "current" | "expired";
export type FlyerAction = "publish" | "withdraw" | "verify";

export const FLYER_STATUS_LABELS: Record<FlyerStatus, string> = {
  draft: "Draft",
  published: "Published",
  withdrawn: "Withdrawn",
};

export const FLYER_TIMING_LABELS: Record<FlyerTiming, string> = {
  upcoming: "Upcoming",
  current: "Current",
  expired: "Ended",
};

export interface FlyerPage {
  id: string;
  /** 1-based. */
  number: number;
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
}

/** A published flyer on the public site. Pages only where the source permits redistribution. */
export interface Flyer {
  id: string;
  slug: string;
  title: string;
  path: string;
  timing: FlyerTiming;
  startDate: string;
  expiryDate: string;
  startsAt: string;
  expiresAt: string;
  timezone: string;
  currencyCode: CurrencyCode;
  scope: DealScope;
  placeLabel: string;
  retailer: { id: string; slug: string; name: string; logoUrl: string | null };
  store: { id: string; slug: string; name: string; path: string } | null;
  /** The original flyer at the retailer: always linked. */
  flyerUrl: string;
  documentUrl: string | null;
  lastVerifiedAt: string | null;
  viewer: { allowed: boolean; pageCount: number };
  cover: FlyerPage | null;
}

export interface FlyerDetail extends Flyer {
  pages: FlyerPage[];
}

export interface FlyerFacets {
  retailers: { slug: string; name: string; count: number }[];
  stores: { slug: string; name: string; retailerName: string }[];
  weeks: { week: string; first: string; last: string }[];
}

export interface AdminFlyerPage extends FlyerPage {
  bytes: number;
  uploadedAt: string;
}

type NamedRef = { id: string; name: string };

export interface AdminFlyer {
  id: string;
  slug: string;
  title: string;
  status: FlyerStatus;
  timing: FlyerTiming;
  availableActions: FlyerAction[];
  retailer: { id: string; name: string; countryCode: string; enabled: boolean; archived: boolean };
  scope: DealScope;
  store: { id: string; name: string; enabled: boolean; archived: boolean } | null;
  region: NamedRef | null;
  cities: NamedRef[];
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
  pages: AdminFlyerPage[];
  viewerAllowed: boolean;
  viewerProblems: string[];
  historicalAccess: boolean;
  dealCounts: Partial<Record<DealStatus, number>>;
  statusHistory: { status: FlyerStatus; at: string; by: NamedRef | null; note: string | null }[];
  publishedAt: string | null;
  lastVerifiedAt: string | null;
  verifiedBy: NamedRef | null;
  notes: string | null;
  publiclyVisible: boolean;
  hiddenReasons: string[];
  publicPath: string | null;
  createdAt: string;
  updatedAt: string;
}
