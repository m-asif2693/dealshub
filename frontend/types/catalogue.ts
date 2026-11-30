/** Mirrors the public catalogue DTOs (backend/src/modules/categories|products/*.dto.ts). */

/** Icons a category card can show (lucide icon names); kept in sync with the API's list. */
export const CATEGORY_ICONS = [
  "shopping-basket",
  "apple",
  "carrot",
  "salad",
  "citrus",
  "cherry",
  "grape",
  "banana",
  "milk",
  "egg",
  "beef",
  "drumstick",
  "ham",
  "fish",
  "shrimp",
  "shell",
  "croissant",
  "sandwich",
  "cake",
  "cup-soda",
  "coffee",
  "beer",
  "wine",
  "cookie",
  "popcorn",
  "candy",
  "lollipop",
  "nut",
  "ice-cream-cone",
  "snowflake",
  "pizza",
  "soup",
  "cooking-pot",
  "package",
  "wheat",
  "leaf",
  "vegan",
  "spray-can",
  "brush",
  "bath",
  "sparkles",
  "pill",
  "baby",
  "paw-print",
  "bone",
] as const;
export type CategoryIcon = (typeof CATEGORY_ICONS)[number];

export interface PublicImage {
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  thumbnailWidth: number;
  thumbnailHeight: number;
}

export interface CategorySummary {
  id: string;
  slug: string;
  name: string;
  /** Site path, e.g. "/ca/ontario/toronto/categories/dairy-and-eggs". */
  path: string;
  icon: CategoryIcon;
  image: PublicImage | null;
}

export interface Subcategory extends CategorySummary {
  description: string | null;
  productCount: number;
}

export interface Category extends Subcategory {
  parent: CategorySummary | null;
  subcategories: Subcategory[];
}

export type SoldBy = "package" | "weight" | "each";

export const SOLD_BY_LABELS: Record<SoldBy, string> = {
  package: "Package with a fixed size",
  weight: "By weight (priced per kg or lb)",
  each: "By the piece",
};

export interface ProductSummary {
  id: string;
  slug: string;
  path: string;
  name: string;
  brand: string | null;
  displayName: string;
  soldBy: SoldBy;
  size: { display: string } | null;
  image: PublicImage | null;
  category: CategorySummary;
  subcategory: CategorySummary | null;
}

export interface ProductSize {
  display: string;
  packCount: number;
  quantity: number;
  unit: string;
  unitLabel: string;
  /** Total weight (g), volume (ml) or count of the whole package. */
  net: { value: number; unit: "g" | "ml" | "each"; display: string };
}

/** A product page. Prices come with verified offers (deals), never from the catalogue. */
export interface Product extends Omit<ProductSummary, "size"> {
  description: string | null;
  size: ProductSize | null;
  barcodes: { code: string; format: string }[];
  attributes: { key: string; label: string; value: string }[];
  updatedAt: string;
}
