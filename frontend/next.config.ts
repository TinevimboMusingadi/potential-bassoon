import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Parallel dev servers (one per agent) need separate build dirs.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  devIndicators: false,
  // The mock API reads ../data/shops at request time; make sure the JSON is traced into server bundles.
  outputFileTracingRoot: path.join(__dirname, ".."),
  outputFileTracingIncludes: {
    "/**": ["../data/shops/**/*.json", "./public/shops/manifest.json"],
  },
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [390, 640, 828, 1080, 1280, 1600, 1920],
  },
};

export default nextConfig;
