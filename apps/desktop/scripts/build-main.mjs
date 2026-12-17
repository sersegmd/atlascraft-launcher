import { build } from "esbuild";

/**
 * Bundles the Electron main process and preload script as CommonJS.
 * Workspace packages resolve to TypeScript sources and are bundled in.
 * Electron must NOT be bundled — it is externalized.
 */
const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron"],
  sourcemap: true,
  minify: false,
};

await build({
  ...common,
  entryPoints: ["electron/main/index.ts"],
  outfile: "dist-electron/main/index.cjs",
});

await build({
  ...common,
  entryPoints: ["electron/preload/index.ts"],
  outfile: "dist-electron/preload/index.cjs",
});

console.log("main + preload bundled");
