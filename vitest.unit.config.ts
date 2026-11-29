import { defineConfig } from "vitest/config";

/** Fast unit tests (no server, no database). The e2e suite has its own config. */
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
