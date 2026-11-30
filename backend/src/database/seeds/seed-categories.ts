import { CategoryModel } from '../../modules/categories/category.model';
import { slugify } from '../../utils/slug';
import { SUGGESTED_TOP_LEVEL_CATEGORIES } from './reference-data/categories';
import type { SeedCounts } from './seed-locations';

/**
 * Inserts the suggested top-level categories that do not exist yet (matched by slug), as global
 * (all countries), enabled categories. Existing categories are never modified.
 */
export async function seedCategories(): Promise<SeedCounts> {
  const counts: SeedCounts = { inserted: 0, updated: 0, unchanged: 0 };
  await CategoryModel.createIndexes();

  for (const [position, seed] of SUGGESTED_TOP_LEVEL_CATEGORIES.entries()) {
    const slug = slugify(seed.name);
    if (await CategoryModel.exists({ slug })) {
      counts.unchanged += 1;
      continue;
    }
    await CategoryModel.create({
      name: seed.name,
      slug,
      description: null,
      parentId: null,
      countryId: null,
      countryCode: null,
      icon: seed.icon,
      image: null,
      sortOrder: (position + 1) * 10,
      enabled: true,
      createdBy: null,
      updatedBy: null,
    });
    counts.inserted += 1;
  }
  return counts;
}
