import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { connectDatabase } from '../../src/config/database';

let currentUri: string | null = null;

function withDatabaseName(baseUri: string, dbName: string): string {
  const match = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(?:\/[^?]*)?(\?.*)?$/.exec(baseUri);
  if (!match) throw new Error(`Unrecognised MongoDB URI: ${baseUri}`);
  return `${match[1]}/${dbName}${match[2] ?? ''}`;
}

/** Connects Mongoose to a fresh, uniquely named database for the current test file. */
export async function connectTestDatabase(): Promise<void> {
  const base = process.env.TEST_MONGO_BASE_URI;
  if (!base) throw new Error('TEST_MONGO_BASE_URI is not set; is the Jest globalSetup configured?');
  const dbName = `dealshub_test_${process.env.JEST_WORKER_ID ?? '0'}_${randomBytes(4).toString('hex')}`;
  currentUri = withDatabaseName(base, dbName);
  await connectDatabase(currentUri, { appName: 'dealshub-tests' });
  // Build schema indexes up front so unique constraints are enforced from the first test.
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

/** Removes all documents but keeps collections and indexes. */
export async function clearTestDatabase(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) return;
  const collections = await db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

/** Drops the test database and disconnects (reconnecting first if a test disconnected). */
export async function disconnectTestDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected && currentUri) {
    await connectDatabase(currentUri, { appName: 'dealshub-tests' });
  }
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
