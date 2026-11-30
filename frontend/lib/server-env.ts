import "server-only";
import { z } from "zod";

/**
 * Server-only configuration (never bundled for the browser). Validated at startup.
 *  - API_INTERNAL_URL: base URL of the Express API as seen from the Next.js server.
 *  - INTERNAL_API_KEY: shared secret sent on server-side API calls (exempts SSR traffic from
 *    per-IP rate limiting). Must match the API's INTERNAL_API_KEY.
 *  - SITE_URL: public origin of the website, used for canonical URLs and the sitemap. An https
 *    SITE_URL also switches auth cookies to `Secure` + the `__Host-` prefix.
 *  - CLIENT_IP_PROXY_HOPS: reverse proxies in front of this server that append to
 *    X-Forwarded-For (AWS ALB = 1, CloudFront + ALB = 2). Used to find the visitor's IP for
 *    sign-in rate limits and the audit log.
 */
const emptyToUndefined = (value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value);

const schema = z.object({
  API_INTERNAL_URL: z.url().default("http://localhost:4000"),
  INTERNAL_API_KEY: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  SITE_URL: z.url().default("http://localhost:3000"),
  CLIENT_IP_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
});

export const serverEnv = schema.parse({
  API_INTERNAL_URL: process.env.API_INTERNAL_URL,
  INTERNAL_API_KEY: process.env.INTERNAL_API_KEY,
  SITE_URL: process.env.SITE_URL,
  CLIENT_IP_PROXY_HOPS: process.env.CLIENT_IP_PROXY_HOPS,
});

export const siteUrl = new URL(serverEnv.SITE_URL);
