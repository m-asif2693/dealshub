import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { buildCityPath } from "@/features/location/location-cookie";
import { siteUrl } from "@/lib/server-env";
import { getCategoriesForCity, getProductPathsForCity } from "@/services/server/catalogue-service";
import { getFlyers } from "@/services/server/flyer-service";
import { getLocationTree } from "@/services/server/location-service";
import { getStoresForCity } from "@/services/server/store-service";

/**
 * XML sitemap of public, indexable pages: the landing page, every available city with its deals
 * page, each city's store listing and store pages, and its catalogue (categories with products,
 * product pages). Generated at request time (cached data) so builds never depend on the API.
 * the weekly flyers page with its current and upcoming flyers. Filtered deal and flyer views,
 * search results and past flyers are not listed (noindex).
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const entries: MetadataRoute.Sitemap = [{ url: siteUrl.toString(), changeFrequency: "weekly", priority: 1 }];

  try {
    const tree = await getLocationTree();
    for (const country of tree) {
      for (const region of country.regions) {
        for (const city of region.cities) {
          const cityPath = buildCityPath({ country: country.slug, region: region.slug, city: city.slug });
          entries.push({ url: new URL(cityPath, siteUrl).toString(), changeFrequency: "daily", priority: 0.8 });
          entries.push({ url: new URL(`${cityPath}/deals`, siteUrl).toString(), changeFrequency: "daily", priority: 0.7 });
          entries.push({ url: new URL(`${cityPath}/flyers`, siteUrl).toString(), changeFrequency: "daily", priority: 0.7 });
          const [stores, categories, productPaths, flyers] = await Promise.all([
            getStoresForCity(country.slug, region.slug, city.slug),
            getCategoriesForCity(country.slug, region.slug, city.slug),
            getProductPathsForCity(country.slug, region.slug, city.slug),
            getFlyers(country.slug, region.slug, city.slug, { pageSize: 100 }),
          ]);
          for (const flyer of flyers?.items ?? []) {
            entries.push({ url: new URL(flyer.path, siteUrl).toString(), changeFrequency: "daily", priority: 0.6 });
          }
          if (stores.items.length > 0) {
            entries.push({ url: new URL(`${cityPath}/stores`, siteUrl).toString(), changeFrequency: "weekly", priority: 0.6 });
            for (const store of stores.items) {
              entries.push({ url: new URL(store.path, siteUrl).toString(), changeFrequency: "weekly", priority: 0.5 });
            }
          }
          const withProducts = categories.flatMap((category) => [category, ...category.subcategories]).filter((category) => category.productCount > 0);
          if (withProducts.length > 0) {
            entries.push({ url: new URL(`${cityPath}/categories`, siteUrl).toString(), changeFrequency: "weekly", priority: 0.6 });
            for (const category of withProducts) {
              entries.push({ url: new URL(category.path, siteUrl).toString(), changeFrequency: "daily", priority: 0.6 });
            }
          }
          for (const path of productPaths) {
            entries.push({ url: new URL(path, siteUrl).toString(), changeFrequency: "daily", priority: 0.5 });
          }
        }
      }
    }
  } catch (error) {
    // Serve the static entries rather than failing the whole sitemap; crawlers retry later.
    console.error("Sitemap: could not load locations", error);
  }

  return entries;
}
