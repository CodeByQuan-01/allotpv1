import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // All db tests share one Postgres. Run test files SEQUENTIALLY so one
    // file's TRUNCATE/seed can't clobber another's state mid-run.
    fileParallelism: false,
  },
});
