import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Adapters + mocks use real HTTP on ephemeral ports; give them time.
    testTimeout: 20000,
  },
});
