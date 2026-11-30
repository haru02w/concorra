import type { NextConfig } from "next";
import { loadBuildEnv } from "./src/infrastructure/config/env";

/** Dev-only origin allowlist: derive it from APP_URL so tunnels work without hardcoding a host. */
function allowedDevOrigins(): string[] {
  const appUrl = process.env.APP_URL;
  if (!appUrl) return [];
  try {
    return [new URL(appUrl).host];
  } catch {
    return [];
  }
}

const nextConfig: NextConfig = {
  allowedDevOrigins: allowedDevOrigins(),
  output: "standalone",
  // Lets the e2e suite run its own server next to `pnpm dev`.
  distDir: loadBuildEnv().NEXT_DIST_DIR,
  // Server-only packages loaded from node_modules at runtime.
  serverExternalPackages: ["pg-boss", "pg", "@prisma/adapter-pg", "unpdf"],
  experimental: {
    // Document uploads are limited to 15 MB (domain); leave room for multipart overhead.
    serverActions: { bodySizeLimit: "16mb" },
  },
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
