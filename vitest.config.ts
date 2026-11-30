import { defineConfig } from "vitest/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * Mirrors the "@/*" path alias from tsconfig.json so tests can import
 * source modules the same way the app does. Without this, any test
 * importing a module that itself uses "@/" (e.g. the calculator
 * registry) fails at import time.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
    },
  },
});
