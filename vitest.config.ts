import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      // Mirror tsconfig.json "paths" so app-level tests can import the
      // workspace packages exactly like Next.js route handlers do.
      "@": path.resolve(__dirname, "."),
      "@allotp/db": path.resolve(__dirname, "packages/db/src/index.ts"),
      "@allotp/providers": path.resolve(__dirname, "packages/providers/src/index.ts"),
    },
  },
  test: {
    include: ["lib/**/*.test.ts", "app/**/*.test.ts"],
    environment: "node",
  },
});
