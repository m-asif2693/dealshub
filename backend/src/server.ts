import './config/load-env';
import type { Server } from 'node:http';
import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/database';
import { env } from './config/env';
import { logger } from './config/logger';
import { closeRedis, initRedis } from './config/redis';
import { closeCatalogueQueue } from './jobs/catalogue-jobs';
import { closeCollectionQueue } from './jobs/collection-jobs';

const SHUTDOWN_TIMEOUT_MS = 15_000;

async function main(): Promise<void> {
  await connectDatabase();
  await initRedis();

  const app = createApp();
  const server: Server = app.listen(env.PORT, env.HOST, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV, version: env.APP_VERSION }, 'DealsHub API listening');
  });
  // Keep idle connections open longer than the AWS ALB idle timeout (60s) to avoid 502s.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down gracefully');
    const forceExit = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();

    server.close(async (closeError) => {
      if (closeError) logger.error({ err: closeError }, 'Error while closing the HTTP server');
      await Promise.allSettled([closeCatalogueQueue(), closeCollectionQueue()]);
      await Promise.allSettled([disconnectDatabase(), closeRedis()]);
      logger.info('Shutdown complete');
      process.exit(closeError ? 1 : 0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
});

main().catch((err: unknown) => {
  logger.fatal({ err }, 'API failed to start');
  process.exit(1);
});
