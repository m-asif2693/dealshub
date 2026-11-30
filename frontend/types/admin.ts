/** Mirrors the admin DTOs of the API (retailers, stores, catalogue, locations, audit log, overview). */
import type { CategoryIcon, ProductSize, SoldBy } from "./catalogue";
import type { DealAction, DealScope, DealStatus, PriceUnit, PromotionType, UnitPrice } from "./deals";
import type { CurrencyCode, PostalCodeFormat } from "./location";
import type { OpeningPeriod } from "./store";

export type IntegrationStatus = "not_started" | "evaluating" | "permission_pending" | "approved" | "integrated" | "blocked";

/** The statuses an admin may set; the others are set by the system once a data source is approved. */
export const ADMIN_SETTABLE_INTEGRATION_STATUSES = ["not_started", "evaluating", "permission_pending", "blocked"] as const;

export const INTEGRATION_STATUS_LABELS: Record<IntegrationStatus, string> = {
  not_started: "Not started",
  evaluating: "Evaluating",
  permission_pending: "Permission pending",
  approved: "Approved",
  integrated: "Integrated",
  blocked: "Blocked",
};

export type LogoPermissionBasis = "retailer_provided" | "brand_guidelines" | "partner_agreement" | "licensed" | "other";

export const LOGO_PERMISSION_LABELS: Record<LogoPermissionBasis, string> = {
  retailer_provided: "Provided by the retailer for this use",
  brand_guidelines: "Allowed by the retailer's published brand guidelines",
  partner_agreement: "Covered by a partner agreement",
  licensed: "Licensed from a data or media provider",
  other: "Other (explain in the notes)",
};

export interface AdminRetailer {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  websiteUrl: string | null;
  officialFlyerUrl: string | null;
  country: { id: string; code: string; name: string; enabled: boolean };
  currencyCode: CurrencyCode;
  logo: {
    url: string;
    width: number;
    height: number;
    bytes: number;
    permissionBasis: LogoPermissionBasis;
    permissionNotes: string | null;
    uploadedAt: string;
  } | null;
  integrationStatus: IntegrationStatus;
  integrationNotes: string | null;
  enabled: boolean;
  archived: boolean;
  archivedAt: string | null;
  storeCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminStore {
  id: string;
  slug: string;
  name: string;
  retailer: { id: string; slug: string; name: string; enabled: boolean; archived: boolean };
  country: { id: string; code: string; name: string };
  region: { id: string; code: string; name: string };
  city: { id: string; slug: string; name: string; enabled: boolean };
  address: { line1: string; line2: string | null; postalCode: string };
  coordinates: { latitude: number; longitude: number } | null;
  timezone: string;
  hours: { periods: OpeningPeriod[]; verified: boolean; verifiedAt: string | null } | null;
  phone: string | null;
  websiteUrl: string | null;
  externalStoreId: string | null;
  enabled: boolean;
  archived: boolean;
  archivedAt: string | null;
  publiclyVisible: boolean;
  publicPath: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCity {
  id: string;
  name: string;
  slug: string;
  code: string;
  enabled: boolean;
  timezone: string;
  coordinates: { latitude: number; longitude: number } | null;
  postalCodePrefixes: string[];
}

export interface AdminRegion {
  id: string;
  code: string;
  slug: string;
  name: string;
  enabled: boolean;
  cities: AdminCity[];
}

export interface AdminCountry {
  id: string;
  code: string;
  slug: string;
  name: string;
  enabled: boolean;
  currencyCode: CurrencyCode;
  regionLabel: string;
  postalCode: { format: PostalCodeFormat; label: string; example: string | null };
  regions: AdminRegion[];
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType: "retailer" | "store" | "user" | "category" | "product" | "match_review" | "deal" | "source" | "listing_review" | "brand_alias" | "flyer";
  entityId: string;
  actor: { id: string | null; name: string | null; email: string | null; role: string; label: string | null };
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  requestId: string | null;
  createdAt: string;
}

export interface AdminOverview {
  retailers: { total: number; enabled: number; archived: number };
  stores: { total: number; enabled: number; archived: number };
  categories: { total: number; enabled: number; topLevel: number };
  products: { total: number; enabled: number; archived: number; merged: number };
  matchReviews: { pending: number };
  listingReviews: { pending: number };
  deals: Record<DealStatus, number>;
  sources: { total: number; enabled: number; approved: number; failing: number; awaitingDecision: number };
  flyers: { draft: number; published: number; withdrawn: number; current: number };
  recentActivity: AuditLogEntry[] | null;
}

// ------------------------------------------------------------------ catalogue

export type ImagePermissionBasis = "own_photo" | "manufacturer_provided" | "retailer_provided" | "licensed" | "open_licence" | "other";

export const IMAGE_PERMISSION_LABELS: Record<ImagePermissionBasis, string> = {
  own_photo: "Photographed by DealsHub",
  manufacturer_provided: "Provided by the manufacturer or brand owner for this use",
  retailer_provided: "Provided by a retailer for this use",
  licensed: "Licensed from an image or data provider",
  open_licence: "Openly licensed (e.g. CC0) - give the source",
  other: "Other (explain in the notes)",
};

export interface CatalogueImage {
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
  bytes: number;
  permissionBasis: ImagePermissionBasis;
  permissionNotes: string | null;
  sourceUrl: string | null;
  uploadedAt: string;
}

export interface AdminCategory {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  parent: { id: string; name: string; slug: string; enabled: boolean } | null;
  country: { code: string; name: string } | null;
  icon: CategoryIcon;
  image: CatalogueImage | null;
  sortOrder: number;
  enabled: boolean;
  effectiveEnabled: boolean;
  productCount: number;
  childCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCategoryNode extends AdminCategory {
  children: AdminCategory[];
}

type CategoryRef = { id: string; name: string; slug: string; enabled: boolean };

export interface AdminProduct {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  displayName: string;
  description: string | null;
  category: CategoryRef;
  subcategory: CategoryRef | null;
  soldBy: SoldBy;
  size: ProductSize | null;
  barcodes: { code: string; format: string; gtin: string }[];
  attributes: Record<string, string>;
  countryCodes: string[];
  image: CatalogueImage | null;
  identity: { brandKey: string | null; tokens: string[]; flags: string[] };
  enabled: boolean;
  archived: boolean;
  archivedAt: string | null;
  merged: { into: { id: string; name: string; slug: string } | null; at: string } | null;
  mergedFromCount: number;
  pendingReviewCount: number;
  publiclyVisible: boolean;
  hiddenReasons: string[];
  publicPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export type MatchVerdict = "exact" | "probable" | "alternative" | "different";

export const MATCH_VERDICT_LABELS: Record<MatchVerdict, string> = {
  exact: "Same product",
  probable: "Possibly the same",
  alternative: "Similar alternative",
  different: "Different",
};

export interface MatchComparison {
  verdict: MatchVerdict;
  method: "barcode" | "normalized_identity" | "similarity";
  score: number;
  nameSimilarity: number;
  reasons: string[];
  differences: string[];
  conflicts: string[];
}

/** A catalogue product the matcher compared with something else. */
export interface MatchCandidate extends Omit<MatchComparison, "nameSimilarity"> {
  product: {
    id: string;
    displayName: string;
    slug: string;
    brand: string | null;
    size: string | null;
    barcodes: string[];
    archived: boolean;
    adminPath: string;
  };
}

export interface MatchPreview {
  input: {
    name: string;
    brand: string | null;
    brandDetected: boolean;
    size: { display: string; netValue: number; netUnit: string } | null;
    sizeSource: "field" | "name" | null;
    sizeProblem: string | null;
    barcode: { code: string; format: string; gtin: string } | null;
    barcodeProblem: string | null;
    identity: { brandKey: string | null; tokens: string[]; flags: string[] };
  };
  decision: "matched" | "needs_review" | "no_match";
  matches: MatchCandidate[];
}

export type MatchReviewStatus = "pending" | "merged" | "distinct" | "obsolete";

export const MATCH_REVIEW_STATUS_LABELS: Record<MatchReviewStatus, string> = {
  pending: "Waiting for review",
  merged: "Merged",
  distinct: "Different products",
  obsolete: "Closed (product left the catalogue)",
};

export const MATCH_REVIEW_SOURCE_LABELS: Record<string, string> = {
  product_created: "When a product was created",
  product_updated: "After a product was edited",
  duplicate_scan: "Nightly duplicate check",
};

export interface ReviewProductSummary {
  id: string;
  displayName: string;
  size: string | null;
  thumbnailUrl: string | null;
  status: "active" | "archived" | "merged";
}

export interface MatchReviewListItem {
  id: string;
  status: MatchReviewStatus;
  verdict: "exact" | "probable";
  score: number;
  source: string;
  product: ReviewProductSummary | null;
  candidate: ReviewProductSummary | null;
  keptProductId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface MatchReview extends MatchReviewListItem {
  reasons: string[];
  differences: string[];
  current: MatchComparison | null;
  productDetails: AdminProduct | null;
  candidateDetails: AdminProduct | null;
  resolvedBy: { id: string; name: string } | null;
  resolutionNote: string | null;
}

export interface DuplicateScanStatus {
  available: boolean;
  state: "idle" | "queued" | "running" | "unknown";
  lastRun: { checked: number; reviewsRaised: number; identitiesRefreshed: number; startedAt: string; finishedAt: string; requestedBy: string | null } | null;
  lastFailure: { failedAt: string; message: string } | null;
  nextScheduledAt: string | null;
}

// ------------------------------------------------------------------ deals

type NamedRef = { id: string; name: string };

export interface AdminDeal {
  id: string;
  status: DealStatus;
  availableActions: DealAction[];
  product: { id: string; displayName: string; slug: string; size: string | null; soldBy: string; visible: boolean };
  retailer: { id: string; name: string; countryCode: string; enabled: boolean; archived: boolean };
  store: { id: string; name: string; enabled: boolean; archived: boolean } | null;
  scope: DealScope;
  region: NamedRef | null;
  cities: NamedRef[];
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
  verifiedBy: NamedRef | null;
  publishedAt: string | null;
  rejectionReason: string | null;
  statusHistory: { status: DealStatus; at: string; by: NamedRef | null; note: string | null }[];
  publiclyVisible: boolean;
  hiddenReasons: string[];
  publicPath: string | null;
  createdAt: string;
  updatedAt: string;
}
