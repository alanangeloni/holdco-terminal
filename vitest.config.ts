import path from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts"],
    // Each worker gets its own throwaway embedded database, so the API tests can
    // truncate tables without stepping on the other suites.
    env: {
      HOLDCO_DB_DIR: ":memory:",
    },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
})
