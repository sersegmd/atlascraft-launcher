import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30000,
  use: {
    baseURL: "http://localhost:5183",
  },
  webServer: {
    command: "pnpm --filter @atlascraft/desktop run dev:renderer",
    port: 5183,
    reuseExistingServer: true,
  },
});
