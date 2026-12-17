import { app, BrowserWindow } from "electron";
import path from "node:path";
import { buildServices } from "./appContext.js";
import { registerIpcHandlers } from "./ipc.js";
import { createMainWindow } from "./window.js";
import { SelfUpdateManager } from "./selfUpdate.js";
import { initSelfUpdate, getSelfUpdateManager } from "./selfUpdateRuntime.js";
import { LAUNCHER_VERSION } from "@atlascraft/shared";

/**
 * AtlasCraft Launcher — Application Core.
 * Lifecycle: single instance → services → IPC gateway → window → recovery.
 */
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let services: ReturnType<typeof buildServices> | null = null;

function distributionRootUrl(): string {
  // Configurable distribution root (spec §5). Never a hardcoded provider.
  const fromEnv = process.env.ATLASCRAFT_DISTRIBUTION_ROOT;
  if (fromEnv) return fromEnv;
  const fromSettings = services?.settings.get("distributionRootUrl");
  return fromSettings ?? "https://updates.example.com/";
}

/** Portable build (electron-builder sets PORTABLE_EXECUTABLE_DIR at runtime):
 * keep all launcher files in a LauncherData folder next to the .exe, so the
 * launcher travels with its data like a game-portable distribution. */
function resolveUserDataDir(): string {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) return path.join(portableDir, "LauncherData");
  return app.getPath("userData");
}

/** First run: seed the editable launcher config and trust key set from the
 * resources bundled by electron-builder (extraResources). Idempotent: an
 * existing user config is never overwritten. Returns the distribution root
 * from the seeded/existing config, when present. */
async function bootstrapFirstRunFiles(
  userDataDir: string,
  resourcesDir: string
): Promise<{ distributionRootUrl?: string }> {
  const fsSync = await import("node:fs");
  const { mkdir, copyFile, readFile } = await import("node:fs/promises");

  const launcherDataDir = path.join(userDataDir, "launcher-data");
  const cacheDir = path.join(launcherDataDir, "cache");
  await mkdir(cacheDir, { recursive: true });

  const configPath = path.join(launcherDataDir, "launcher-config.json");
  const bundledConfig = path.join(resourcesDir, "launcher-config.json");
  if (!fsSync.existsSync(configPath) && fsSync.existsSync(bundledConfig)) {
    await copyFile(bundledConfig, configPath);
  }

  const keySetPath = path.join(cacheDir, "keyset.json");
  const bundledKeySet = path.join(resourcesDir, "keyset.json");
  if (!fsSync.existsSync(keySetPath) && fsSync.existsSync(bundledKeySet)) {
    await copyFile(bundledKeySet, keySetPath);
  }

  if (!fsSync.existsSync(configPath)) return {};
  try {
    const config = JSON.parse(await readFile(configPath, "utf8")) as {
      distributionRootUrl?: string;
    };
    return { distributionRootUrl: config.distributionRootUrl };
  } catch {
    return {};
  }
}

app.whenReady().then(async () => {
  const userDataDir = resolveUserDataDir();
  const resourcesDir =
    (process as unknown as { resourcesPath?: string }).resourcesPath ?? userDataDir;
  const boot = await bootstrapFirstRunFiles(userDataDir, resourcesDir);

  services = buildServices(userDataDir, boot.distributionRootUrl ?? distributionRootUrl());

  const configPath = path.join(services.paths.launcherDataDir, "launcher-config.json");
  const { existsSync, readFileSync } = await import("node:fs");
  if (existsSync(configPath)) {
    try {
      const config = JSON.parse(readFileSync(configPath, "utf8")) as { distributionRootUrl?: string };
      if (config.distributionRootUrl) {
        services.settings.set("distributionRootUrl", config.distributionRootUrl);
      }
    } catch {
      // ignore malformed dev config
    }
  }

  // Key set bootstrap: apply the last persisted trust state, then refresh.
  await services.trustStore.load();
  try {
    const keySetPath = path.join(services.paths.cacheDir, "keyset.json");
    if (existsSync(keySetPath)) {
      const keySet = JSON.parse(await (await import("node:fs")).promises.readFile(keySetPath, "utf8"));
      await services.trustStore.acceptKeySet(keySet);
    }
  } catch {
    // startup continues offline; catalog refresh will surface the error
  }

  initSelfUpdate(
    (config) =>
      new SelfUpdateManager({
        ...config,
        currentVersion: LAUNCHER_VERSION,
        trustStore: services!.trustStore,
      }),
    {
      distributionRootUrl: distributionRootUrl(),
      currentVersion: LAUNCHER_VERSION,
      stagingDir: services.paths.stagingDir,
      trustStore: services.trustStore,
    }
  );

  // Installation recovery: clean interrupted staging installs.
  services.installer.recoverInterrupted().catch(() => {});

  await registerIpcHandlers(services, () => mainWindow);
  mainWindow = createMainWindow(path.join(__dirname, "../preload/index.cjs"));

  // Offline-first: catalog refresh happens in the background.
  services.provider
    .getReleaseCatalog()
    .then((catalog) => {
      services?.settings.set("cachedCatalog", JSON.stringify(catalog));
    })
    .catch(() => {});
});

app.on("second-instance", () => {
  mainWindow?.focus();
});

app.on("window-all-closed", () => {
  // Platform-specific self-update activation happens only after safe shutdown.
  try {
    getSelfUpdateManager().activatePendingUpdate();
  } catch {
    // no pending update or manager not initialized
  }
  services?.db.close();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
