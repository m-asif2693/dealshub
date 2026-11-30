import type { BarcodeFormat } from '../catalogue/normalization/gtin';
import { foldText } from '../catalogue/normalization/text';
import { formatNetQuantity, type NetUnit, type SizeUnit, sizeUnitLabel } from '../catalogue/normalization/size';
import { cityPathOf, type CategorySummaryDto } from '../categories/category.dto';
import type { CategoryRecord } from '../categories/category.model';
import type { LocationContext } from '../locations/location.types';
import { type CatalogueImageDto, type PublicImageDto, toCatalogueImageDto, toPublicImageDto } from '../media/catalogue-image';
import type { ProductRecord, ProductSize, SoldBy } from './product.model';

/** "Natrel" + "2% Milk" -> "Natrel 2% Milk"; no repetition when the name already starts with the brand. */
export function productDisplayName(product: Pick<ProductRecord, 'name' | 'brand'>): string {
  if (!product.brand) return product.name;
  const name = foldText(product.name);
  const brand = foldText(product.brand);
  return name === brand || name.startsWith(`${brand} `) ? product.name : `${product.brand} ${product.name}`;
}

export function productPath(location: LocationContext, slug: string): string {
  return `${cityPathOf(location)}/products/${slug}`;
}

export interface ProductSizeDto {
  display: string;
  packCount: number;
  quantity: number;
  unit: SizeUnit;
  unitLabel: string;
  /** Total quantity in grams, millilitres or a count (weight or volume of the whole package). */
  net: { value: number; unit: NetUnit; display: string };
}

export function toProductSizeDto(size: ProductSize | null): ProductSizeDto | null {
  if (!size) return null;
  return {
    display: size.display,
    packCount: size.packCount,
    quantity: size.quantity,
    unit: size.unit,
    unitLabel: sizeUnitLabel(size.unit),
    net: { value: size.netValue, unit: size.netUnit, display: formatNetQuantity(size.netValue, size.netUnit) },
  };
}

/** Product card on listings. */
export interface ProductSummaryDto {
  id: string;
  slug: string;
  /** Site path, e.g. "/ca/ontario/toronto/products/natrel-2-percent-milk-2-l". */
  path: string;
  name: string;
  brand: string | null;
  displayName: string;
  soldBy: SoldBy;
  size: { display: string } | null;
  image: PublicImageDto | null;
  category: CategorySummaryDto;
  subcategory: CategorySummaryDto | null;
}

/** Product page. Prices are not part of the catalogue: offers arrive with deals (Phase 4). */
export interface ProductDto extends Omit<ProductSummaryDto, 'size'> {
  description: string | null;
  size: ProductSizeDto | null;
  barcodes: { code: string; format: BarcodeFormat }[];
  attributes: { key: string; label: string; value: string }[];
  updatedAt: string;
}

export function attributeLabel(key: string): string {
  const words = key.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function toProductSummaryDto(
  product: ProductRecord,
  category: CategorySummaryDto,
  subcategory: CategorySummaryDto | null,
  location: LocationContext,
): ProductSummaryDto {
  return {
    id: product._id.toString(),
    slug: product.slug,
    path: productPath(location, product.slug),
    name: product.name,
    brand: product.brand,
    displayName: productDisplayName(product),
    soldBy: product.soldBy,
    size: product.size ? { display: product.size.display } : null,
    image: toPublicImageDto(product.image),
    category,
    subcategory,
  };
}

export function toProductDto(
  product: ProductRecord,
  category: CategorySummaryDto,
  subcategory: CategorySummaryDto | null,
  location: LocationContext,
): ProductDto {
  return {
    ...toProductSummaryDto(product, category, subcategory, location),
    description: product.description,
    size: toProductSizeDto(product.size),
    barcodes: product.barcodes.map(({ code, format }) => ({ code, format })),
    attributes: Object.entries(product.attributes ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({ key, label: attributeLabel(key), value })),
    updatedAt: product.updatedAt.toISOString(),
  };
}

type CategoryRef = { id: string; name: string; slug: string; enabled: boolean };

export interface AdminProductDto {
  id: string;
  slug: string;
  name: string;
  brand: string | null;
  displayName: string;
  description: string | null;
  category: CategoryRef;
  subcategory: CategoryRef | null;
  soldBy: SoldBy;
  size: ProductSizeDto | null;
  barcodes: { code: string; format: BarcodeFormat; gtin: string }[];
  attributes: Record<string, string>;
  countryCodes: string[];
  image: CatalogueImageDto | null;
  identity: { brandKey: string | null; tokens: string[]; flags: string[] };
  enabled: boolean;
  archived: boolean;
  archivedAt: string | null;
  merged: { into: { id: string; name: string; slug: string } | null; at: string } | null;
  /** Products that were merged into this one. */
  mergedFromCount: number;
  pendingReviewCount: number;
  publiclyVisible: boolean;
  /** Why the product is not on the website, in plain words. */
  hiddenReasons: string[];
  /** Product page in the first launched city of a country where it is sold, if any. */
  publicPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminProductContext {
  categories: Map<string, CategoryRecord>;
  mergedInto: Map<string, ProductRecord>;
  mergedFromCounts: Map<string, number>;
  pendingReviewCounts: Map<string, number>;
  /** Launched city path per country code ("CA" -> "/ca/ontario/toronto"). */
  launchedCityPaths: Map<string, string>;
}

function categoryRef(category: CategoryRecord | undefined, id: string): CategoryRef {
  return category
    ? { id, name: category.name, slug: category.slug, enabled: category.enabled }
    : { id, name: 'Unknown category', slug: '', enabled: false };
}

export function hiddenReasons(product: ProductRecord, context: AdminProductContext): string[] {
  const reasons: string[] = [];
  if (product.mergedIntoId) return ['Merged into another product'];
  if (product.archivedAt) reasons.push('Archived');
  if (!product.enabled) reasons.push('Not enabled');
  const category = context.categories.get(product.categoryId.toString());
  if (!category) reasons.push('Its category no longer exists');
  else if (!category.enabled) reasons.push(`Category "${category.name}" is disabled`);
  if (product.subcategoryId) {
    const subcategory = context.categories.get(product.subcategoryId.toString());
    if (!subcategory) reasons.push('Its subcategory no longer exists');
    else if (!subcategory.enabled) reasons.push(`Subcategory "${subcategory.name}" is disabled`);
  }
  if (!product.countryCodes.some((code) => context.launchedCityPaths.has(code))) {
    reasons.push('Not sold in a country with a launched city yet');
  }
  return reasons;
}

export function toAdminProductDto(product: ProductRecord, context: AdminProductContext): AdminProductDto {
  const id = product._id.toString();
  const reasons = hiddenReasons(product, context);
  const into = product.mergedIntoId ? context.mergedInto.get(product.mergedIntoId.toString()) : undefined;
  const cityPath = product.countryCodes.map((code) => context.launchedCityPaths.get(code)).find(Boolean) ?? null;
  return {
    id,
    slug: product.slug,
    name: product.name,
    brand: product.brand,
    displayName: productDisplayName(product),
    description: product.description,
    category: categoryRef(context.categories.get(product.categoryId.toString()), product.categoryId.toString()),
    subcategory: product.subcategoryId
      ? categoryRef(context.categories.get(product.subcategoryId.toString()), product.subcategoryId.toString())
      : null,
    soldBy: product.soldBy,
    size: toProductSizeDto(product.size),
    barcodes: product.barcodes.map(({ code, format, gtin }) => ({ code, format, gtin })),
    attributes: { ...(product.attributes ?? {}) },
    countryCodes: [...product.countryCodes],
    image: toCatalogueImageDto(product.image),
    identity: { brandKey: product.identity.brandKey, tokens: [...product.identity.tokens], flags: [...product.identity.flags] },
    enabled: product.enabled,
    archived: product.archivedAt !== null,
    archivedAt: product.archivedAt ? product.archivedAt.toISOString() : null,
    merged: product.mergedIntoId
      ? {
          into: into ? { id: into._id.toString(), name: productDisplayName(into), slug: into.slug } : null,
          at: (product.mergedAt ?? product.updatedAt).toISOString(),
        }
      : null,
    mergedFromCount: context.mergedFromCounts.get(id) ?? 0,
    pendingReviewCount: context.pendingReviewCounts.get(id) ?? 0,
    publiclyVisible: reasons.length === 0,
    hiddenReasons: reasons,
    publicPath: cityPath ? `${cityPath}/products/${product.slug}` : null,
    createdAt: product.createdAt.toISOString(),
    updatedAt: product.updatedAt.toISOString(),
  };
}

/** Fields recorded in the audit log for product changes. */
export function productAuditSnapshot(product: ProductRecord): Record<string, unknown> {
  return {
    name: productDisplayName(product),
    slug: product.slug,
    brand: product.brand,
    description: product.description,
    categoryId: product.categoryId.toString(),
    subcategoryId: product.subcategoryId ? product.subcategoryId.toString() : null,
    soldBy: product.soldBy,
    size: product.size ? product.size.display : null,
    barcodes: product.barcodes.map((barcode) => barcode.code),
    attributes: product.attributes ?? {},
    countryCodes: product.countryCodes,
    enabled: product.enabled,
    archivedAt: product.archivedAt ? product.archivedAt.toISOString() : null,
    mergedIntoId: product.mergedIntoId ? product.mergedIntoId.toString() : null,
    image: product.image ? { key: product.image.key, permissionBasis: product.image.permissionBasis } : null,
  };
}
