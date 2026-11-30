import * as os from 'node:os';
import mongoose from 'mongoose';
import { withTimeout } from '../utils/with-timeout';
import { env, isProductionLike } from './env';
import { logger } from './logger';

let listenersAttached = false;
let disconnectRequested = false;

function attachConnectionListeners(): void {
  if (listenersAttached) return;
  listenersAttached = true;
  const connection = mongoose.connection;
  connection.on('connected', () => logger.info('MongoDB connected'));
  connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  connection.on('disconnected', () => {
    if (disconnectRequested) logger.info('MongoDB connection closed');
    else logger.warn('MongoDB disconnected unexpectedly');
  });
  connection.on('error', (err: unknown) => logger.error({ err }, 'MongoDB connection error'));
}

/**
 * Connects the shared Mongoose connection.
 *
 * - `sanitizeFilter` neutralises `$`-operator injection in query filters. Operators written
 *   by our own repositories must therefore be wrapped in `trusted()`, e.g.
 *   `{ countryId: trusted({ $in: ids }) }`; user input never is.
 * - Automatic index builds are disabled in staging/production; indexes are created
 *   explicitly with `npm run db:indexes` as part of a deployment.
 */
export async function connectDatabase(
  uri: string = env.MONGODB_URI,
  options: { appName?: string } = {},
): Promise<typeof mongoose> {
  disconnectRequested = false;
  mongoose.set('strictQuery', true);
  mongoose.set('sanitizeFilter', true);
  attachConnectionListeners();
  return mongoose.connect(uri, {
    appName: options.appName ?? 'dealshub-api',
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: env.MONGODB_MAX_POOL_SIZE,
    autoIndex: !isProductionLike,
    // Supply Node's `os` module directly. The driver otherwise loads it with a dynamic
    // import(), which fails silently inside sandboxes such as Jest's CommonJS runtime and
    // makes the server reject the handshake ("Missing required sub-document 'driver'").
    runtimeAdapters: { os },
  });
}

export async function disconnectDatabase(): Promise<void> {
  disconnectRequested = true;
  await mongoose.disconnect();
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}

/** Round-trips a `ping` command and returns the latency in milliseconds. */
export async function pingDatabase(timeoutMs = 2000): Promise<number> {
  const db = mongoose.connection.db;
  if (!db || !isDatabaseConnected()) throw new Error('MongoDB is not connected');
  const startedAt = performance.now();
  await withTimeout(db.command({ ping: 1 }), timeoutMs, 'MongoDB ping timed out');
  return Math.round(performance.now() - startedAt);
}
