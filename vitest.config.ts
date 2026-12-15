/**
 * Vitest Configuration
 * @file Test projects for offline unit and integration tests, clean consumer installs, and the packed smoke test.
 *
 * @see https://vitest.dev/config/
 */

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // `npm run test:coverage` reports which source branches the offline tests reach. There's no threshold.
    coverage: {
      provider: "v8",
      include: ["src/**/*.{ts,mjs}"],
      reporter: ["text-summary", "html"],
      reportsDirectory: "coverage",
    },
    projects: [
      {
        test: {
          name: "offline",
          include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: "consumer",
          include: ["tests/consumer/**/*.test.ts"],
          // Registry installs are about ten times as slow on GitHub's Windows runners, and removing each
          // consumer's dependencies takes time too.
          testTimeout: process.platform === "win32" ? 3_600_000 : 1_800_000,
          hookTimeout: 300_000,
          maxConcurrency: 4,
        },
      },
      {
        test: {
          name: "smoke",
          include: ["tests/smoke/**/*.test.ts"],
          testTimeout: 300_000,
          hookTimeout: 300_000,
        },
      },
    ],
  },
});
