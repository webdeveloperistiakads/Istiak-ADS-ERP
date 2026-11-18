import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// Static export is mandatory (cPanel hosting): no server features, no dynamic
// route segments. Record pages take `?id=` query parameters instead.
const nextConfig: NextConfig = {
  // Keep verification servers separate from any developer's running .next cache.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Local dev only: `next dev` proxies /api to Django so the session and XSRF cookies are
// same-origin. trailingSlash first redirects /api/v1/x to /api/v1/x/; the rewrite drops the
// slash again because Django routes have none. The static export never uses this.
const DJANGO_ORIGIN = process.env.DJANGO_DEV_ORIGIN ?? "http://127.0.0.1:8000";

export default function config(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER) return nextConfig;
  return {
    ...nextConfig,
    // Daily summaries can take up to 120 seconds after the report commits.
    experimental: { proxyTimeout: 180_000 },
    rewrites: async () => [{ source: "/api/:path*/", destination: `${DJANGO_ORIGIN}/api/:path*` }],
  };
}
