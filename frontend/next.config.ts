import path from "node:path";
import type { NextConfig } from "next";

/** frontend/ is an independent app (not an npm workspace); pin the root explicitly. */
const appRoot = path.resolve(__dirname);

/**
 * Where the Next.js server reaches the Express API. Used for server-side rendering and
 * for proxying browser calls to `/api/v1/*` (so the browser stays same-origin).
 * Rewrites are compiled at build time: pass API_INTERNAL_URL as a build argument in Docker.
 * In AWS the load balancer routes `/api/*` to the API directly and this proxy is unused.
 */
const apiInternalUrl = (process.env.API_INTERNAL_URL ?? "http://localhost:4000").replace(/\/+$/, "");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=(), geolocation=(self)" },
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      // Image uploads go through Server Actions: flyer pages up to 8 MB, product/category images
      // up to 5 MB (logos 2 MB), plus multipart overhead.
      bodySizeLimit: "9mb",
    },
  },
  // Docker images use the self-contained standalone server (see Dockerfile).
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  outputFileTracingRoot: appRoot,
  turbopack: {
    root: appRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return {
      beforeFiles: [{ source: "/api/v1/:path*", destination: `${apiInternalUrl}/api/v1/:path*` }],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
