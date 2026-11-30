import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/server-env";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Private, transactional and duplicate-content URLs are never indexed.
        disallow: ["/api/", "/location", "/login", "/admin", "/profile", "/favorites", "/shopping-lists", "/notifications"],
      },
    ],
    sitemap: new URL("/sitemap.xml", siteUrl).toString(),
  };
}
