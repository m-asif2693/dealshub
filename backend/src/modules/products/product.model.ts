import { model, Schema, type Types } from 'mongoose';
import { SLUG_PATTERN } from '../../utils/slug';
import { BARCODE_FORMATS, type BarcodeFormat } from '../catalogue/normalization/gtin';
import type { ProductIdentity } from '../catalogue/normalization/identity';
import { NET_UNITS, type NetUnit, SIZE_UNITS, type SizeUnit } from '../catalogue/normalization/size';
import { type CatalogueImage, catalogueImageSchema } from '../media/catalogue-image';

/**
 * How a product is sold: a fixed package ("2 L"), by weight (loose produce, deli: priced per kg/lb)
 * or by the piece without a stated quantity ("1 pineapple").
 */
export const SOLD_BY = ['package', 'weight', 'each'] as const;
export type SoldBy = (typeof SOLD_BY)[number];

export interface ProductSize {
  packCount: number;
  quantity: number;
  unit: SizeUnit;
  /** Total quantity in grams, millilitres or a count; used for size matching and unit prices. */
  netValue: number;
  netUnit: NetUnit;
  display: string;
}

export interface ProductBarcode {
  code: string;
  format: BarcodeFormat;
  /** Canonical 14-digit GTIN; unique across the catalogue. */
  gtin: string;
}

/**
 * A catalogue product, independent of any retailer (spec 5): offers from several retailers will
 * reference the same product once its identity is confirmed.
 */
export interface ProductAttrs {
  name: string;
  slug: string;
  brand: string | null;
  description: string | null;
  /** Top-level category. */
  categoryId: Types.ObjectId;
  /** Subcategory of categoryId, when assigned. */
  subcategoryId: Types.ObjectId | null;
  soldBy: SoldBy;
  /** Required when soldBy is "package", absent otherwise. */
  size: ProductSize | null;
  barcodes: ProductBarcode[];
  /** Normalised key/value attributes, e.g. { fat: "2%" }. */
  attributes: Record<string, string>;
  /** ISO country codes where the product is sold. */
  countryCodes: string[];
  image: CatalogueImage | null;
  /** Normalised identity used by matching (see catalogue/normalization). */
  identity: ProductIdentity;
  /** Folded words for catalogue search. */
  searchTokens: string[];
  enabled: boolean;
  archivedAt: Date | null;
  /** Set when a reviewer confirmed this product duplicates another one; the product is retired. */
  mergedIntoId: Types.ObjectId | null;
  mergedAt: Date | null;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type ProductRecord = ProductAttrs & { _id: Types.ObjectId };

const sizeSchema = new Schema<ProductSize>(
  {
    packCount: { type: Number, required: true, min: 1 },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, required: true, enum: SIZE_UNITS },
    netValue: { type: Number, required: true, min: 0 },
    netUnit: { type: String, required: true, enum: NET_UNITS },
    display: { type: String, required: true, maxlength: 60 },
  },
  { _id: false },
);

const barcodeSchema = new Schema<ProductBarcode>(
  {
    code: { type: String, required: true, match: /^\d{8,14}$/ },
    format: { type: String, required: true, enum: BARCODE_FORMATS },
    gtin: { type: String, required: true, match: /^\d{14}$/ },
  },
  { _id: false },
);

const identitySchema = new Schema<ProductIdentity>(
  {
    version: { type: Number, required: true },
    brandKey: { type: String, default: null },
    tokens: { type: [String], default: [] },
    flags: { type: [String], default: [] },
  },
  { _id: false },
);

const productSchema = new Schema<ProductAttrs>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 160 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    brand: { type: String, default: null, trim: true, maxlength: 80 },
    description: { type: String, default: null, trim: true, maxlength: 2000 },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    subcategoryId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    soldBy: { type: String, required: true, enum: SOLD_BY, default: 'package' },
    size: { type: sizeSchema, default: null },
    barcodes: { type: [barcodeSchema], default: [] },
    attributes: { type: Schema.Types.Mixed, default: () => ({}) },
    countryCodes: { type: [{ type: String, uppercase: true, match: /^[A-Z]{2}$/ }], default: [] },
    image: { type: catalogueImageSchema, default: null },
    identity: { type: identitySchema, required: true },
    searchTokens: { type: [String], default: [] },
    enabled: { type: Boolean, required: true, default: false },
    archivedAt: { type: Date, default: null },
    mergedIntoId: { type: Schema.Types.ObjectId, ref: 'Product', default: null },
    mergedAt: { type: Date, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'products', minimize: false },
);

productSchema.index({ slug: 1 }, { unique: true });
// A barcode identifies exactly one catalogue product. Products without barcodes are not indexed.
productSchema.index(
  { 'barcodes.gtin': 1 },
  { unique: true, partialFilterExpression: { 'barcodes.gtin': { $type: 'string' } }, name: 'barcodes_gtin_unique' },
);
// Public listings: visible products of a country, by category.
productSchema.index({ countryCodes: 1, enabled: 1, archivedAt: 1, categoryId: 1, subcategoryId: 1, name: 1 });
// Matching candidates: same brand / same size / shared words.
productSchema.index({ 'identity.brandKey': 1, 'size.netUnit': 1, 'size.netValue': 1 });
productSchema.index({ 'size.netUnit': 1, 'size.netValue': 1 });
productSchema.index({ 'identity.tokens': 1 });
// Catalogue search (prefix match on folded words). Atlas Search replaces this in production (Phase 4).
productSchema.index({ searchTokens: 1 });
productSchema.index({ mergedIntoId: 1 });
productSchema.index({ updatedAt: -1 });

export const ProductModel = model<ProductAttrs>('Product', productSchema);
