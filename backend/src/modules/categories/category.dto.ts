import { type CatalogueImageDto, type PublicImageDto, toCatalogueImageDto, toPublicImageDto } from '../media/catalogue-image';
import type { LocationContext } from '../locations/location.types';
import type { CategoryIcon, CategoryRecord } from './category.model';

/** "/ca/ontario/toronto" for a resolved location. */
export function cityPathOf(location: LocationContext): string {
  return `/${location.country.slug}/${location.region.slug}/${location.city.slug}`;
}

export function categoryPath(location: LocationContext, slug: string): string {
  return `${cityPathOf(location)}/categories/${slug}`;
}

/**
 * Whether a category shows on the website of a country: enabled, available in that country, and
 * (for a subcategory) its parent too.
 */
export function isCategoryVisible(category: CategoryRecord, parent: CategoryRecord | null, countryCode: string): boolean {
  const own = category.enabled && (category.countryCode === null || category.countryCode === countryCode);
  if (!own) return false;
  if (!category.parentId) return true;
  return !!parent && parent.enabled && (parent.countryCode === null || parent.countryCode === countryCode);
}

export interface CategorySummaryDto {
  id: string;
  slug: string;
  name: string;
  path: string;
  icon: CategoryIcon;
  image: PublicImageDto | null;
}

export interface SubcategoryDto extends CategorySummaryDto {
  description: string | null;
  productCount: number;
}

/** Public category with its visible subcategories and product counts for the location. */
export interface CategoryDto extends SubcategoryDto {
  parent: CategorySummaryDto | null;
  subcategories: SubcategoryDto[];
}

export function toCategorySummaryDto(category: CategoryRecord, location: LocationContext): CategorySummaryDto {
  return {
    id: category._id.toString(),
    slug: category.slug,
    name: category.name,
    path: categoryPath(location, category.slug),
    icon: category.icon,
    image: toPublicImageDto(category.image),
  };
}

export interface AdminCategoryDto {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  parent: { id: string; name: string; slug: string; enabled: boolean } | null;
  country: { code: string; name: string } | null;
  icon: CategoryIcon;
  image: CatalogueImageDto | null;
  sortOrder: number;
  enabled: boolean;
  /** Enabled and, for a subcategory, its parent enabled too. */
  effectiveEnabled: boolean;
  /** Products assigned to this category (directly or through a subcategory), merged ones excluded. */
  productCount: number;
  childCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCategoryTreeNode extends AdminCategoryDto {
  children: AdminCategoryDto[];
}

export function toAdminCategoryDto(
  category: CategoryRecord,
  parent: CategoryRecord | null,
  countryNames: Map<string, string>,
  productCount: number,
  childCount: number,
): AdminCategoryDto {
  return {
    id: category._id.toString(),
    slug: category.slug,
    name: category.name,
    description: category.description,
    parent: parent ? { id: parent._id.toString(), name: parent.name, slug: parent.slug, enabled: parent.enabled } : null,
    country: category.countryCode ? { code: category.countryCode, name: countryNames.get(category.countryCode) ?? category.countryCode } : null,
    icon: category.icon,
    image: toCatalogueImageDto(category.image),
    sortOrder: category.sortOrder,
    enabled: category.enabled,
    effectiveEnabled: category.enabled && (parent ? parent.enabled : true),
    productCount,
    childCount,
    createdAt: category.createdAt.toISOString(),
    updatedAt: category.updatedAt.toISOString(),
  };
}

/** Fields recorded in the audit log for category changes. */
export function categoryAuditSnapshot(category: CategoryRecord): Record<string, unknown> {
  return {
    name: category.name,
    slug: category.slug,
    description: category.description,
    parentId: category.parentId ? category.parentId.toString() : null,
    countryCode: category.countryCode,
    icon: category.icon,
    sortOrder: category.sortOrder,
    enabled: category.enabled,
    image: category.image ? { key: category.image.key, permissionBasis: category.image.permissionBasis } : null,
  };
}
