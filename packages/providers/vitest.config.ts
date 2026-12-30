import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Adapters + mocks use real HTTP on ephemeral ports; give them time.
    testTimeout: 20000,
    // DB-backed tests (waterfall, release-hold) must use the dedicated test
    // database — never the shared dev DB (`allotp`). setup guards + this env
    // keep test pools and library code (src/db.ts in @allotp/db) aligned.
    env: {
      DATABASE_URL: "postgres://allotp:allotp@localhost:5433/allotp_test",
    },
  },
});
