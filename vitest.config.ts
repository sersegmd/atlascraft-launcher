import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@atlascraft/shared": path.resolve(__dirname, "packages/shared/src/index.ts"),
      "@atlascraft/security": path.resolve(__dirname, "packages/security/src/index.ts"),
      "@atlascraft/distribution": path.resolve(__dirname, "packages/distribution/src/index.ts"),
      "@atlascraft/installer": path.resolve(__dirname, "packages/installer/src/index.ts"),
      "@atlascraft/database": path.resolve(__dirname, "packages/database/src/index.ts"),
      "@atlascraft/runtime": path.resolve(__dirname, "packages/runtime/src/index.ts"),
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
