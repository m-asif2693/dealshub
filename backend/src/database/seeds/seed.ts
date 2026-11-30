import '../../config/load-env';
import { connectDatabase, disconnectDatabase } from '../../config/database';
import { logger } from '../../config/logger';
import { seedCategories } from './seed-categories';
import { seedLocations } from './seed-locations';
import { seedPreparedRetailers } from './seed-retailers';

/**
 * Seeds REFERENCE data. Idempotent, safe on every deployment.
 *   - locations: countries, provinces/states, the launch city
 *   - prepared retailer configurations (disabled, no data source) from the specification
 *   - the top-level product categories suggested by the specification (no products)
 *
 *   npm run seed         insert missing records only
 *   npm run seed:sync    also update reference fields of existing LOCATION records
 *                        (retailers and categories are never modified once created)
 */
async function main(): Promise<void> {
  const sync = process.argv.includes('--sync');
  await connectDatabase(undefined, { appName: 'dealshub-seed' });
  try {
    const locations = await seedLocations({ sync });
    logger.info({ sync, report: locations }, 'Location reference data seeded');
    const retailers = await seedPreparedRetailers();
    logger.info({ report: retailers }, 'Prepared retailer configurations seeded');
    const categories = await seedCategories();
    logger.info({ report: categories }, 'Top-level product categories seeded');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'Seeding failed');
  process.exitCode = 1;
});
