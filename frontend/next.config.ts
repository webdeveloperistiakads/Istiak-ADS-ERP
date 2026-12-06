import { networkInterfaces } from "node:os";
import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// Static export is mandatory (cPanel hosting): no server features, no dynamic
// route segments. Record pages take `?id=` query parameters instead.
const nextConfig: NextConfig = {
  // Keep verification servers separate from any developer's running .next cache.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  output: "export",
  trailingSlash: true,
  skipTrailingSlashRedirect: true,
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

/** This PC's LAN IPv4 addresses, so a phone on the same Wi-Fi can load `next dev` scripts. */
function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((net) => net && net.family === "IPv4" && !net.internal)
    .map((net) => net!.address)
    .filter((address) => !address.startsWith("169.254."));
}

export default function config(phase: string): NextConfig {
  if (phase !== PHASE_DEVELOPMENT_SERVER) {
    // Production build forces HTTP mode; mock mode is strictly development-only.
    if (process.env.NEXT_PUBLIC_API_MODE === "mock") {
      process.env.NEXT_PUBLIC_API_MODE = "http";
    }
    return nextConfig;
  }
  return {
    ...nextConfig,
    // `page.dev.tsx` routes (the design-system preview) exist only under `next dev`.
    pageExtensions: ["dev.tsx", "tsx", "ts", "jsx", "js"],
    // Next blocks dev assets/HMR for other hosts unless listed (phone testing on the LAN).
    // DEV_ALLOWED_HOSTS adds more hosts, e.g. a Cloudflare quick tunnel (comma separated).
    allowedDevOrigins: [
      ...lanAddresses(),
      "*.trycloudflare.com",
      ...(process.env.DEV_ALLOWED_HOSTS ?? "").split(",").map((host) => host.trim()).filter(Boolean),
    ],
    // Daily summaries (120 s) and long task lists on a local model can take minutes; chat sends progress meanwhile.
    experimental: { proxyTimeout: 600_000 },
    rewrites: async () => [
      { source: "/api/:path*", destination: `${DJANGO_ORIGIN}/api/:path*` },
      { source: "/api/:path*/", destination: `${DJANGO_ORIGIN}/api/:path*` },
    ],
  };
}
