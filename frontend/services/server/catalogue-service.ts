import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { isValidLocationSlugs } from "@/features/location/location-cookie";
import { ApiError } from "@/lib/api/http";
import type { Category, Product, ProductSummary } from "@/types/catalogue";
import type { Paginated, PaginationMeta } from "@/types/store";
import { apiGet, apiGetPage } from "./api-client";

/**
 * Public catalogue data for city pages. Cached for minutes and tagged, so admin changes (Server
 * Actions call `updateTag(CATALOGUE_CACHE_TAG)`) show up on the next request.
 */
export const CATALOGUE_CACHE_TAG = "catalogue";

export const PRODUCTS_PAGE_SIZE = 24;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Sitemap safety limit: 50 pages of 100 products per city (split into several sitemaps later). */
const SITEMAP_MAX_PAGES = 50;

function isUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 400);
}

function emptyPage(pageSize: number): PaginationMeta {
  return { page: 1, pageSize, totalItems: 0, totalPages: 0, hasNextPage: false, hasPreviousPage: false };
}

/** Visible top-level categories of a city with their subcategories and product counts. */
export async function getCategoriesForCity(country: string, region: string, city: string): Promise<Category[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city)) return [];
  try {
    return await apiGet<Category[]>("/categories", { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return [];
    throw error;
  }
}

export async function getCategory(country: string, region: string, city: string, categorySlug: string): Promise<Category | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city) || !SLUG.test(categorySlug)) return null;
  try {
    return await apiGet<Category>(`/categories/${categorySlug}`, { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}

export async function getProductsForCity(
  country: string,
  region: string,
  city: string,
  options: { category?: string; page?: number; pageSize?: number } = {},
): Promise<Paginated<ProductSummary>> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_CACHE_TAG);
  const pageSize = options.pageSize ?? PRODUCTS_PAGE_SIZE;
  if (!isValidLocationSlugs(country, region, city) || (options.category && !SLUG.test(options.category))) {
    return { items: [], meta: emptyPage(pageSize) };
  }
  try {
    const { data, meta } = await apiGetPage<ProductSummary[], PaginationMeta>("/products", {
      country,
      region,
      city,
      category: options.category,
      page: options.page ?? 1,
      pageSize,
    });
    return { items: data, meta: meta ?? emptyPage(pageSize) };
  } catch (error) {
    if (isUnavailable(error)) return { items: [], meta: emptyPage(pageSize) };
    throw error;
  }
}

/**
 * A product page. For a product that was merged into another one, the API answers with the
 * product kept (its slug then differs from the requested one).
 */
export async function getProduct(country: string, region: string, city: string, productSlug: string): Promise<Product | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(CATALOGUE_CACHE_TAG);
  if (!isValidLocationSlugs(country, region, city) || !SLUG.test(productSlug)) return null;
  try {
    return await apiGet<Product>(`/products/${productSlug}`, { country, region, city });
  } catch (error) {
    if (isUnavailable(error)) return null;
    throw error;
  }
}

/** Every visible product path of a city, for the sitemap. */
export async function getProductPathsForCity(country: string, region: string, city: string): Promise<string[]> {
  const paths: string[] = [];
  for (let page = 1; page <= SITEMAP_MAX_PAGES; page += 1) {
    const result = await getProductsForCity(country, region, city, { page, pageSize: 100 });
    paths.push(...result.items.map((product) => product.path));
    if (!result.meta.hasNextPage) break;
  }
  return paths;
}
