import { defineConfig } from "vitest/config";

// The package's own tests: `npm test` runs them after the type check.
export default defineConfig({
  test: {
    include: ["src/__tests__/**/*.test.ts"],
    // The tests run the real tools (ESLint, jscpd, git, vitest) on small scratch trees.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      // The command's entry file runs on import: what it does is in the modules it calls, which are tested.
      exclude: ["src/__tests__/**", "src/block.ts"],
      reporter: ["text"],
    },
  },
});
