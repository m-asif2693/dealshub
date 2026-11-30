import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Runs before each test file is loaded (Jest `setupFiles`), i.e. before src/config/env.ts
 * parses the environment. Tests never read a developer's .env file.
 */
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = process.env.TEST_LOG_LEVEL ?? 'silent';
// Placeholder so configuration parses; each test file connects to its own database
// via tests/helpers/database.ts.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/dealshub_test_placeholder';
delete process.env.REDIS_URL;
process.env.INTERNAL_API_KEY = 'test-internal-api-key-0123456789abcdef';
process.env.FRONTEND_URL = 'http://localhost:3000';
process.env.CORS_ORIGINS = '';
process.env.RATE_LIMIT_MAX = '10000';
// Disable the location directory cache so tests observe database changes immediately.
process.env.LOCATION_CACHE_TTL_SECONDS = '0';
process.env.JWT_ACCESS_SECRET = 'test-jwt-access-secret-not-for-production-0123456789';
process.env.ACCESS_TOKEN_TTL_SECONDS = '900';
process.env.SESSION_TTL_DAYS = '30';
// Uploaded files go to a per-process temporary directory.
process.env.STORAGE_DRIVER = 'local';
process.env.LOCAL_STORAGE_DIR = join(tmpdir(), `dealshub-test-uploads-${process.pid}`);
delete process.env.MEDIA_PUBLIC_BASE_URL;
// Service credential of the collectors (Phase 5 collection protocol).
process.env.COLLECTOR_API_TOKEN = 'test-collector-token-0123456789abcdef-0123456789';
// Email: tests install an in-memory mailer (setMailer); the file outbox is never written.
process.env.MAIL_DRIVER = 'none';
delete process.env.GOOGLE_CLIENT_ID;
delete process.env.GOOGLE_CLIENT_SECRET;
delete process.env.GOOGLE_REDIRECT_URI;
