import type { CategoryIcon } from '../../../modules/categories/category.model';

/**
 * The top-level grocery categories suggested by the specification (section 5.2), in its order.
 * This is DealsHub's own taxonomy (reference data, like the location list), not product data:
 * no products are seeded. Admins add subcategories, rename, reorder or disable categories freely;
 * the seed never touches a category once it exists.
 */
export interface CategorySeed {
  name: string;
  icon: CategoryIcon;
}

export const SUGGESTED_TOP_LEVEL_CATEGORIES: readonly CategorySeed[] = [
  { name: 'Fruits & Vegetables', icon: 'apple' },
  { name: 'Dairy & Eggs', icon: 'milk' },
  { name: 'Meat & Poultry', icon: 'drumstick' },
  { name: 'Seafood', icon: 'fish' },
  { name: 'Bakery', icon: 'croissant' },
  { name: 'Beverages', icon: 'cup-soda' },
  { name: 'Snacks', icon: 'cookie' },
  { name: 'Frozen Foods', icon: 'snowflake' },
  { name: 'Pantry', icon: 'package' },
  { name: 'Rice & Grains', icon: 'wheat' },
  { name: 'Cleaning Supplies', icon: 'spray-can' },
  { name: 'Personal Care', icon: 'bath' },
  { name: 'Baby Products', icon: 'baby' },
  { name: 'Pet Supplies', icon: 'paw-print' },
];
