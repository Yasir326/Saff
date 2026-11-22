import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Phone tests use the LAN address. Dev mode otherwise blocks /_next scripts
  // from that host, so the check-in page stays on “Loading mosques…”.
  allowedDevOrigins: ['192.168.*.*'],
  serverExternalPackages: ['exceljs'],
  turbopack: {
    rules: {
      "*.css": {
        condition: { not: { path: /\.module\.css$/ } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
