/**
 * Retailers the specification asks us to PREPARE (section 4.3 / 4.4). These are configuration
 * records only: they are created DISABLED, with integration status "not_started", no data source,
 * no logo, no description and no stores. Being listed here says nothing about permission to use a
 * retailer's data. An admin reviews and enables each one.
 *
 * Only facts an admin can verify in seconds are included: the brand name and its public homepage.
 */
export interface PreparedRetailerSeed {
  countryCode: 'CA' | 'US';
  name: string;
  slug: string;
  websiteUrl: string;
}

export const PREPARED_RETAILERS: readonly PreparedRetailerSeed[] = [
  { countryCode: 'CA', name: 'Walmart Canada', slug: 'walmart', websiteUrl: 'https://www.walmart.ca/' },
  { countryCode: 'CA', name: 'No Frills', slug: 'no-frills', websiteUrl: 'https://www.nofrills.ca/' },
  { countryCode: 'CA', name: 'Loblaws', slug: 'loblaws', websiteUrl: 'https://www.loblaws.ca/' },
  { countryCode: 'CA', name: 'FreshCo', slug: 'freshco', websiteUrl: 'https://www.freshco.com/' },
  { countryCode: 'CA', name: 'Metro', slug: 'metro', websiteUrl: 'https://www.metro.ca/' },
  { countryCode: 'CA', name: 'Sobeys', slug: 'sobeys', websiteUrl: 'https://www.sobeys.com/' },
  { countryCode: 'CA', name: 'Food Basics', slug: 'food-basics', websiteUrl: 'https://www.foodbasics.ca/' },
  { countryCode: 'CA', name: 'Costco Canada', slug: 'costco', websiteUrl: 'https://www.costco.ca/' },
  { countryCode: 'US', name: 'Walmart US', slug: 'walmart', websiteUrl: 'https://www.walmart.com/' },
  { countryCode: 'US', name: 'Target', slug: 'target', websiteUrl: 'https://www.target.com/' },
  { countryCode: 'US', name: 'Kroger', slug: 'kroger', websiteUrl: 'https://www.kroger.com/' },
  { countryCode: 'US', name: 'Aldi', slug: 'aldi', websiteUrl: 'https://www.aldi.us/' },
  { countryCode: 'US', name: 'Publix', slug: 'publix', websiteUrl: 'https://www.publix.com/' },
  { countryCode: 'US', name: 'Safeway', slug: 'safeway', websiteUrl: 'https://www.safeway.com/' },
  { countryCode: 'US', name: 'Whole Foods Market', slug: 'whole-foods-market', websiteUrl: 'https://www.wholefoodsmarket.com/' },
  { countryCode: 'US', name: 'Costco US', slug: 'costco', websiteUrl: 'https://www.costco.com/' },
];
