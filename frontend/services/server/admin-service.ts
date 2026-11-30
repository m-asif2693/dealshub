import "server-only";
import { ApiError } from "@/lib/api/http";
import type { DealStatus } from "@/types/deals";
import type {
  AdminSource,
  BrandAlias,
  IngestionRejection,
  ListingReview,
  ListingReviewStatus,
  PermissionStatus,
  SourceOptions,
  SyncRun,
  SyncRunStatus,
} from "@/types/sources";
import type {
  AdminCategory,
  AdminDeal,
  AdminCategoryNode,
  AdminCountry,
  AdminOverview,
  AdminProduct,
  AdminRetailer,
  AdminStore,
  AuditLogEntry,
  DuplicateScanStatus,
  MatchPreview,
  MatchReview,
  MatchReviewListItem,
} from "@/types/admin";
import type { AdminFlyer, FlyerStatus, FlyerTiming } from "@/types/flyers";
import type { Paginated, PaginationMeta } from "@/types/store";
import { authenticatedApi } from "./session";

/** Admin reads. Every call runs as the signed-in user and is authorised by the API. */

type Query = Record<string, string | number | boolean | undefined>;

async function page<T>(path: string, query: Query): Promise<Paginated<T>> {
  const { data, meta } = await authenticatedApi<T[], PaginationMeta>(path, { query });
  return {
    items: data,
    meta: meta ?? { page: 1, pageSize: data.length, totalItems: data.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
  };
}

async function orNull<T>(load: () => Promise<{ data: T }>): Promise<T | null> {
  try {
    return (await load()).data;
  } catch (error) {
    if (error instanceof ApiError && (error.status === 404 || error.status === 400)) return null;
    throw error;
  }
}

export async function getAdminOverview(): Promise<AdminOverview> {
  return (await authenticatedApi<AdminOverview>("/admin/overview")).data;
}

export async function getAdminLocations(): Promise<AdminCountry[]> {
  return (await authenticatedApi<AdminCountry[]>("/admin/locations")).data;
}

export interface RetailerListParams {
  q?: string;
  country?: string;
  status?: "active" | "archived" | "all";
  page?: number;
  pageSize?: number;
}

export function listAdminRetailers(params: RetailerListParams): Promise<Paginated<AdminRetailer>> {
  return page<AdminRetailer>("/admin/retailers", { ...params });
}

export function getAdminRetailer(id: string): Promise<AdminRetailer | null> {
  return orNull(() => authenticatedApi<AdminRetailer>(`/admin/retailers/${encodeURIComponent(id)}`));
}

export interface StoreListParams {
  q?: string;
  retailerId?: string;
  cityId?: string;
  status?: "active" | "archived" | "all";
  page?: number;
  pageSize?: number;
}

export function listAdminStores(params: StoreListParams): Promise<Paginated<AdminStore>> {
  return page<AdminStore>("/admin/stores", { ...params });
}

export function getAdminStore(id: string): Promise<AdminStore | null> {
  return orNull(() => authenticatedApi<AdminStore>(`/admin/stores/${encodeURIComponent(id)}`));
}

export function listAuditLogs(params: { entityType?: string; entityId?: string; page?: number; pageSize?: number }): Promise<Paginated<AuditLogEntry>> {
  return page<AuditLogEntry>("/admin/audit-logs", { ...params });
}

/** Every retailer (including archived ones) as a lightweight option list for selects and filters. */
export async function listRetailerOptions(): Promise<{ id: string; name: string; countryCode: string; archived: boolean }[]> {
  const options: { id: string; name: string; countryCode: string; archived: boolean }[] = [];
  for (let pageNumber = 1; pageNumber <= 10; pageNumber += 1) {
    const result = await listAdminRetailers({ status: "all", page: pageNumber, pageSize: 100 });
    options.push(...result.items.map((r) => ({ id: r.id, name: r.name, countryCode: r.country.code, archived: r.archived })));
    if (!result.meta.hasNextPage) break;
  }
  return options;
}

// ------------------------------------------------------------------ catalogue

/** Every category as a tree (top-level categories with their subcategories). */
export async function getAdminCategoryTree(): Promise<AdminCategoryNode[]> {
  return (await authenticatedApi<AdminCategoryNode[]>("/admin/categories")).data;
}

export function getAdminCategory(id: string): Promise<AdminCategory | null> {
  return orNull(() => authenticatedApi<AdminCategory>(`/admin/categories/${encodeURIComponent(id)}`));
}

export interface ProductListParams {
  q?: string;
  categoryId?: string;
  status?: "active" | "archived" | "merged" | "all";
  sort?: "name_asc" | "updated_desc" | "created_desc";
  page?: number;
  pageSize?: number;
}

export function listAdminProducts(params: ProductListParams): Promise<Paginated<AdminProduct>> {
  return page<AdminProduct>("/admin/products", { ...params });
}

export function getAdminProduct(id: string): Promise<AdminProduct | null> {
  return orNull(() => authenticatedApi<AdminProduct>(`/admin/products/${encodeURIComponent(id)}`));
}

/** Brand spellings already in use, most used first (suggestions for the product form). */
export async function listBrandSuggestions(): Promise<string[]> {
  const { data } = await authenticatedApi<{ brand: string; productCount: number }[]>("/admin/products/brands");
  return data.map((row) => row.brand);
}

export function listMatchReviews(params: { status?: string; page?: number; pageSize?: number }): Promise<Paginated<MatchReviewListItem>> {
  return page<MatchReviewListItem>("/admin/match-reviews", { ...params });
}

export function getMatchReview(id: string): Promise<MatchReview | null> {
  return orNull(() => authenticatedApi<MatchReview>(`/admin/match-reviews/${encodeURIComponent(id)}`));
}

export async function listProductMatchReviews(productId: string): Promise<MatchReviewListItem[]> {
  return (await authenticatedApi<MatchReviewListItem[]>(`/admin/match-reviews/for-product/${encodeURIComponent(productId)}`)).data;
}

export async function getDuplicateScanStatus(): Promise<DuplicateScanStatus> {
  return (await authenticatedApi<DuplicateScanStatus>("/admin/match-reviews/scan")).data;
}

/** Runs the matcher on a listing (read-only: nothing is saved). */
export async function previewMatch(input: { name: string; brand?: string; size?: string; barcode?: string }): Promise<MatchPreview> {
  return (await authenticatedApi<MatchPreview>("/admin/products/match-preview", { method: "POST", json: input })).data;
}

// ------------------------------------------------------------------ deals

export interface DealListParams {
  status?: DealStatus | "all";
  retailerId?: string;
  cityId?: string;
  productId?: string;
  flyerId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

/** Deals for review and management, with the number of deals in each status. */
export async function listAdminDeals(params: DealListParams): Promise<Paginated<AdminDeal> & { counts: Record<DealStatus, number> }> {
  const { data, meta } = await authenticatedApi<AdminDeal[], PaginationMeta & { counts: Record<DealStatus, number> }>("/admin/deals", {
    query: { ...params },
  });
  const empty: Record<DealStatus, number> = { pending_review: 0, active: 0, expired: 0, stale: 0, unverified: 0, rejected: 0 };
  return {
    items: data,
    meta: meta ?? { page: 1, pageSize: data.length, totalItems: data.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    counts: meta?.counts ?? empty,
  };
}

export function getAdminDeal(id: string): Promise<AdminDeal | null> {
  return orNull(() => authenticatedApi<AdminDeal>(`/admin/deals/${encodeURIComponent(id)}`));
}

/** Every non-archived store as options for the deal form (stores of the chosen retailer are shown). */
export async function listStoreOptions(): Promise<{ id: string; name: string; retailerId: string; city: string }[]> {
  const options: { id: string; name: string; retailerId: string; city: string }[] = [];
  for (let pageNumber = 1; pageNumber <= 10; pageNumber += 1) {
    const result = await listAdminStores({ status: "active", page: pageNumber, pageSize: 100 });
    options.push(...result.items.map((store) => ({ id: store.id, name: store.name, retailerId: store.retailer.id, city: store.city.name })));
    if (!result.meta.hasNextPage) break;
  }
  return options;
}

// ------------------------------------------------------------------ data collection (Phase 5)

export interface SourceListParams {
  q?: string;
  retailerId?: string;
  enabled?: "true" | "false";
  permissionStatus?: PermissionStatus;
  page?: number;
  pageSize?: number;
}

export function listAdminSources(params: SourceListParams): Promise<Paginated<AdminSource>> {
  return page<AdminSource>("/admin/sources", { ...params });
}

export function getAdminSource(id: string): Promise<AdminSource | null> {
  return orNull(() => authenticatedApi<AdminSource>(`/admin/sources/${encodeURIComponent(id)}`));
}

export async function getSourceOptions(): Promise<SourceOptions> {
  return (await authenticatedApi<SourceOptions>("/admin/sources/options")).data;
}

export async function listSyncRuns(params: { sourceId?: string; status?: SyncRunStatus; page?: number; pageSize?: number }): Promise<Paginated<SyncRun> & { counts: Record<SyncRunStatus, number> | null }> {
  const { data, meta } = await authenticatedApi<SyncRun[], PaginationMeta & { counts?: Record<SyncRunStatus, number> }>("/admin/sync-runs", { query: { ...params } });
  return {
    items: data,
    meta: meta ?? { page: 1, pageSize: data.length, totalItems: data.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    counts: meta?.counts ?? null,
  };
}

export function getSyncRun(id: string): Promise<SyncRun | null> {
  return orNull(() => authenticatedApi<SyncRun>(`/admin/sync-runs/${encodeURIComponent(id)}`));
}

export function listIngestionRejections(params: { sourceId?: string; syncRunId?: string; page?: number; pageSize?: number }): Promise<Paginated<IngestionRejection>> {
  return page<IngestionRejection>("/admin/ingestion-rejections", { ...params });
}

export async function listListingReviews(params: { status?: ListingReviewStatus | "resolved" | "all"; sourceId?: string; page?: number; pageSize?: number }): Promise<Paginated<ListingReview> & { pending: number }> {
  const { data, meta } = await authenticatedApi<ListingReview[], PaginationMeta & { pending?: number }>("/admin/listing-reviews", { query: { ...params } });
  return {
    items: data,
    meta: meta ?? { page: 1, pageSize: data.length, totalItems: data.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    pending: meta?.pending ?? 0,
  };
}

export function getListingReview(id: string): Promise<ListingReview | null> {
  return orNull(() => authenticatedApi<ListingReview>(`/admin/listing-reviews/${encodeURIComponent(id)}`));
}

export async function listBrandAliases(): Promise<BrandAlias[]> {
  return (await authenticatedApi<BrandAlias[]>("/admin/brand-aliases")).data;
}

// ------------------------------------------------------------------ weekly flyers (Phase 6)

export interface FlyerListParams {
  status?: FlyerStatus | "all";
  timing?: FlyerTiming;
  retailerId?: string;
  sourceId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

/** Flyers for management, with the number of flyers in each status. */
export async function listAdminFlyers(params: FlyerListParams): Promise<Paginated<AdminFlyer> & { counts: Record<FlyerStatus, number> }> {
  const { data, meta } = await authenticatedApi<AdminFlyer[], PaginationMeta & { counts: Record<FlyerStatus, number> }>("/admin/flyers", {
    query: { ...params },
  });
  return {
    items: data,
    meta: meta ?? { page: 1, pageSize: data.length, totalItems: data.length, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
    counts: meta?.counts ?? { draft: 0, published: 0, withdrawn: 0 },
  };
}

export function getAdminFlyer(id: string): Promise<AdminFlyer | null> {
  return orNull(() => authenticatedApi<AdminFlyer>(`/admin/flyers/${encodeURIComponent(id)}`));
}

/** A retailer's sources, for the flyer form (pages are allowed only with a permitting source). */
export async function listSourceOptions(): Promise<{ id: string; name: string; retailerId: string; permissionStatus: string; redistributionAllowed: boolean }[]> {
  const options: { id: string; name: string; retailerId: string; permissionStatus: string; redistributionAllowed: boolean }[] = [];
  for (let pageNumber = 1; pageNumber <= 10; pageNumber += 1) {
    const result = await listAdminSources({ page: pageNumber, pageSize: 100 });
    options.push(
      ...result.items
        .filter((source) => source.retailer)
        .map((source) => ({
          id: source.id,
          name: source.name,
          retailerId: source.retailer!.id,
          permissionStatus: source.permission.status,
          redistributionAllowed: source.permission.status === "approved" && source.permission.redistributionAllowed,
        })),
    );
    if (!result.meta.hasNextPage) break;
  }
  return options;
}
