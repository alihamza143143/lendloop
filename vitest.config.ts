import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // convex-test runs Convex functions in the edge runtime, close to Convex's own.
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts"],
  },
});
