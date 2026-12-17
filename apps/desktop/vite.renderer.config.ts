import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import path from "node:path";

// Scripts in apps/desktop run with cwd = apps/desktop, so relative paths
// resolve against the package directory regardless of config loading details.
const desktopDir = process.cwd();

export default defineConfig({
  root: path.join(desktopDir, "renderer"),
  plugins: [vue()],
  base: "./",
  build: {
    outDir: path.join(desktopDir, "dist-renderer"),
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      "@": path.join(desktopDir, "renderer/src"),
      "@atlascraft/ui": path.join(desktopDir, "../../packages/ui/src"),
    },
  },
  server: {
    port: 5183,
    strictPort: true,
  },
});
