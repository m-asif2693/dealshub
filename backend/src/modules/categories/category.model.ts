import { model, Schema, type Types } from 'mongoose';
import { SLUG_PATTERN } from '../../utils/slug';
import { type CatalogueImage, catalogueImageSchema } from '../media/catalogue-image';

/**
 * Icons a category card can show (names from the icon set used by the website). A curated list
 * keeps the choice safe and needs no image licence.
 */
export const CATEGORY_ICONS = [
  'shopping-basket',
  'apple',
  'carrot',
  'salad',
  'citrus',
  'cherry',
  'grape',
  'banana',
  'milk',
  'egg',
  'beef',
  'drumstick',
  'ham',
  'fish',
  'shrimp',
  'shell',
  'croissant',
  'sandwich',
  'cake',
  'cup-soda',
  'coffee',
  'beer',
  'wine',
  'cookie',
  'popcorn',
  'candy',
  'lollipop',
  'nut',
  'ice-cream-cone',
  'snowflake',
  'pizza',
  'soup',
  'cooking-pot',
  'package',
  'wheat',
  'leaf',
  'vegan',
  'spray-can',
  'brush',
  'bath',
  'sparkles',
  'pill',
  'baby',
  'paw-print',
  'bone',
] as const;
export type CategoryIcon = (typeof CATEGORY_ICONS)[number];

/**
 * Two-level product taxonomy (spec 5.2): top-level categories ("Dairy & Eggs") and their
 * subcategories ("Milk"). A category is global (countryId null) or exists in one country only.
 */
export interface CategoryAttrs {
  name: string;
  /** Unique across all categories; used in URLs such as /ca/ontario/toronto/categories/dairy-and-eggs. */
  slug: string;
  description: string | null;
  /** null for top-level categories; subcategories cannot have children. */
  parentId: Types.ObjectId | null;
  /** null = available in every country. */
  countryId: Types.ObjectId | null;
  countryCode: string | null;
  icon: CategoryIcon;
  image: CatalogueImage | null;
  /** Position among siblings (ascending). */
  sortOrder: number;
  /** Disabled categories (and the subcategories of a disabled category) are hidden from the website. */
  enabled: boolean;
  createdBy: Types.ObjectId | null;
  updatedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CategoryRecord = CategoryAttrs & { _id: Types.ObjectId };

const categorySchema = new Schema<CategoryAttrs>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120, match: SLUG_PATTERN },
    description: { type: String, default: null, trim: true, maxlength: 500 },
    parentId: { type: Schema.Types.ObjectId, ref: 'Category', default: null },
    countryId: { type: Schema.Types.ObjectId, ref: 'Country', default: null },
    countryCode: { type: String, default: null, uppercase: true, match: /^[A-Z]{2}$/ },
    icon: { type: String, required: true, enum: CATEGORY_ICONS, default: 'shopping-basket' },
    image: { type: catalogueImageSchema, default: null },
    sortOrder: { type: Number, required: true, default: 0 },
    enabled: { type: Boolean, required: true, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, collection: 'categories' },
);

categorySchema.index({ slug: 1 }, { unique: true });
categorySchema.index({ parentId: 1, sortOrder: 1, name: 1 });

export const CategoryModel = model<CategoryAttrs>('Category', categorySchema);
