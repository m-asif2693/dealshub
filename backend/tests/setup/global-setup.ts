import { MongoMemoryServer } from 'mongodb-memory-server';

/**
 * Starts ONE throwaway MongoDB for the whole test run (each test file then uses its own
 * database on it). Set TEST_MONGODB_URI to use an existing server instead, e.g. in CI.
 *
 * Tip: set MONGOMS_SYSTEM_BINARY to a local `mongod` to skip the one-time binary download.
 */
export default async function globalSetup(): Promise<void> {
  if (process.env.TEST_MONGODB_URI) {
    process.env.TEST_MONGO_BASE_URI = process.env.TEST_MONGODB_URI;
    return;
  }
  const server = await MongoMemoryServer.create();
  (globalThis as { __MONGO_SERVER__?: MongoMemoryServer }).__MONGO_SERVER__ = server;
  process.env.TEST_MONGO_BASE_URI = server.getUri();
}
