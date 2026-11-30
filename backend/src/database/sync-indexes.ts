import '../config/load-env';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { logger } from '../config/logger';
import { registeredModels } from './models';

/**
 * Creates any missing indexes declared in the Mongoose schemas (non-destructive: existing
 * indexes are never dropped). Automatic index builds are disabled in staging/production,
 * so run this during each deployment: `npm run db:indexes:prod`.
 */
async function main(): Promise<void> {
  await connectDatabase(undefined, { appName: 'dealshub-indexes' });
  try {
    for (const model of registeredModels) {
      await model.createIndexes();
      const indexes = await model.listIndexes();
      logger.info({ collection: model.collection.collectionName, indexes: indexes.map((i) => i.name) }, 'Indexes ensured');
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'Index synchronisation failed');
  process.exitCode = 1;
});
