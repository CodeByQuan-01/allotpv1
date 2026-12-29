import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // All db tests share one Postgres. Run test files SEQUENTIALLY so one
    // file's TRUNCATE/seed can't clobber another's state mid-run.
    fileParallelism: false,
    // Leave the canonical 6 pricing rules behind after the suite (tests
    // truncate + reseed subsets mid-run). Vitest 5 removed the standalone
    // `globalTeardown` option — a globalSetup file may export a named
    // `teardown` function that Vitest runs after all tests (the file has no
    // default export, so nothing runs before the suite).
    globalSetup: "./src/__tests__/teardown.ts",
  },
});
