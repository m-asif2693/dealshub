import { tmpdir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { E2E_ADMIN, E2E_COLLECTOR_TOKEN, E2E_MAIL_DIR_NAME, E2E_REVIEWER, E2E_STAFF_PASSWORD } from "./e2e/support/accounts";

/**
 * End-to-end tests run the REAL stack: the Express API against a dedicated MongoDB database
 * (seeded with reference data and two staff accounts) and a production build of this Next.js app.
 * Ports and database differ from local development so tests never touch dev data.
 *
 *   npm run test:e2e:install   # once: download Chromium
 *   npm run test:e2e
 *
 * Requires a MongoDB server (E2E_MONGODB_URI, default mongodb://127.0.0.1:27017/dealshub_e2e).
 * Redis is not needed: the API reports it as not configured.
 */
const API_PORT = Number(process.env.E2E_API_PORT ?? 4100);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 3100);
const MONGODB_URI = process.env.E2E_MONGODB_URI ?? "mongodb://127.0.0.1:27017/dealshub_e2e";
const INTERNAL_API_KEY = "e2e-internal-api-key-not-a-secret-0123456789";
const WEB_URL = `http://localhost:${WEB_PORT}`;

const createStaff = (account: { email: string; name: string; role: string }) =>
  `npm run admin:create -- --email ${account.email} --name "${account.name}" --role ${account.role} --update-existing`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  timeout: 60_000,
  use: {
    baseURL: WEB_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop-chrome", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command: ["npm run seed", createStaff(E2E_ADMIN), createStaff(E2E_REVIEWER), "npx tsx src/server.ts"].join(" && "),
      cwd: "../backend",
      url: `http://localhost:${API_PORT}/health/ready`,
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        NODE_ENV: "development",
        LOG_LEVEL: "warn",
        PORT: String(API_PORT),
        MONGODB_URI,
        REDIS_URL: "",
        INTERNAL_API_KEY,
        JWT_ACCESS_SECRET: "e2e-jwt-secret-not-a-secret-0123456789abcdef",
        ADMIN_PASSWORD: E2E_STAFF_PASSWORD,
        // The data-collection journey runs the real Python collector against this API.
        COLLECTOR_API_TOKEN: E2E_COLLECTOR_TOKEN,
        STORAGE_DRIVER: "local",
        LOCAL_STORAGE_DIR: path.join(tmpdir(), "dealshub-e2e-uploads"),
        // Password-reset emails land in a local outbox the shopper journey reads.
        MAIL_DRIVER: "file",
        MAIL_FILE_DIR: path.join(tmpdir(), E2E_MAIL_DIR_NAME),
        FRONTEND_URL: WEB_URL,
        LOCATION_CACHE_TTL_SECONDS: "5",
      },
    },
    {
      command: `npm run build && npm run start -- --port ${WEB_PORT}`,
      url: WEB_URL + "/robots.txt",
      timeout: 300_000,
      reuseExistingServer: false,
      env: {
        API_INTERNAL_URL: `http://localhost:${API_PORT}`,
        INTERNAL_API_KEY,
        SITE_URL: WEB_URL,
        CLIENT_IP_PROXY_HOPS: "1",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  ],
});
