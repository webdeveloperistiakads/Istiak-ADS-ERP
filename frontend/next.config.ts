import type { NextConfig } from "next";

// Static export is mandatory (cPanel hosting): no server features, no dynamic
// route segments. Record pages take `?id=` query parameters instead.
const nextConfig: NextConfig = {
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

export default nextConfig;
