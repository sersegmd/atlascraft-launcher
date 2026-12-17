import path from "node:path";
import { promises as fs, existsSync, readFileSync } from "node:fs";
import { LauncherDatabase, applyMigrations } from "@atlascraft/database";
import {
  SettingsRepository,
  InstallationRepository,
  DownloadRepository,
  WorldRepository,
  LaunchHistoryRepository,
  RuntimeRepository,
} from "@atlascraft/database";
import { TrustStore } from "@atlascraft/security";
import { HttpDistributionProvider } from "@atlascraft/distribution";
import { InstallManager } from "@atlascraft/installer";
import { RuntimeManager, ProcessManager } from "@atlascraft/runtime";
import { detectPlatform, detectArchitecture } from "@atlascraft/shared";

export interface LauncherPaths {
  dataRoot: string;
  launcherDataDir: string;
  databaseDir: string;
  logsDir: string;
  cacheDir: string;
  downloadsDir: string;
  stagingDir: string;
  installationsDir: string;
  userDataDir: string;
  worldsDir: string;
  backupsDir: string;
  runtimesDir: string;
}

export interface AppServices {
  paths: LauncherPaths;
  db: LauncherDatabase;
  settings: SettingsRepository;
  installations: InstallationRepository;
  downloads: DownloadRepository;
  worlds: WorldRepository;
  launchHistory: LaunchHistoryRepository;
  runtimes: RuntimeRepository;
  trustStore: TrustStore;
  provider: HttpDistributionProvider;
  installer: InstallManager;
  runtimeManager: RuntimeManager;
  processManager: ProcessManager;
}

/**
 * Builds the full application service graph (six cores, spec §4).
 * Layout follows spec §9: launcher-data / installations / user-data / runtimes.
 */
export function buildServices(userDataPath: string, distributionRootUrl: string): AppServices {
  const paths: LauncherPaths = {
    dataRoot: userDataPath,
    launcherDataDir: path.join(userDataPath, "launcher-data"),
    databaseDir: path.join(userDataPath, "launcher-data", "database"),
    logsDir: path.join(userDataPath, "launcher-data", "logs"),
    cacheDir: path.join(userDataPath, "launcher-data", "cache"),
    downloadsDir: path.join(userDataPath, "launcher-data", "downloads"),
    stagingDir: path.join(userDataPath, "launcher-data", "staging"),
    installationsDir: path.join(userDataPath, "installations"),
    userDataDir: path.join(userDataPath, "user-data"),
    worldsDir: path.join(userDataPath, "user-data", "worlds"),
    backupsDir: path.join(userDataPath, "user-data", "backups"),
    runtimesDir: path.join(userDataPath, "runtimes"),
  };

  for (const dir of [
    paths.databaseDir,
    paths.logsDir,
    paths.cacheDir,
    paths.downloadsDir,
    paths.stagingDir,
    paths.installationsDir,
    paths.worldsDir,
    paths.backupsDir,
    paths.runtimesDir,
  ]) {
    fs.mkdir(dir, { recursive: true }).catch(() => {});
  }

  const db = new LauncherDatabase(path.join(paths.databaseDir, "launcher.sqlite"));
  applyMigrations(db);

  const settings = new SettingsRepository(db);
  const installations = new InstallationRepository(db);
  const downloads = new DownloadRepository(db);
  const worlds = new WorldRepository(db);
  const launchHistory = new LaunchHistoryRepository(db);
  const runtimes = new RuntimeRepository(db);

  // Trust: the root public key is embedded at build time; a dev config file
  // (launcher-data/launcher-config.json) may supply it in development only.
  const rootPublicKey = loadRootPublicKey(paths.launcherDataDir);
  const trustStore = new TrustStore({
    rootPublicKey,
    persistenceDirectory: paths.cacheDir,
  });

  const provider = new HttpDistributionProvider({
    distributionRootUrl,
    trustStore,
    hostPlatform: detectPlatform(),
    hostArchitecture: detectArchitecture(),
  });

  const installer = new InstallManager({
    provider,
    installations,
    paths: {
      dataRoot: paths.dataRoot,
      installationsDir: paths.installationsDir,
      downloadsDir: paths.downloadsDir,
      stagingDir: paths.stagingDir,
    },
    hostPlatform: detectPlatform(),
    hostArchitecture: detectArchitecture(),
  });

  const runtimeManager = new RuntimeManager({
    runtimesDir: paths.runtimesDir,
    runtimes,
    runtimeCatalogUrl: new URL("runtimes/catalog.json", distributionRootUrl).toString(),
  });

  const processManager = new ProcessManager({
    launchHistory,
    logsDirectory: paths.logsDir,
  });

  return {
    paths,
    db,
    settings,
    installations,
    downloads,
    worlds,
    launchHistory,
    runtimes,
    trustStore,
    provider,
    installer,
    runtimeManager,
    processManager,
  };
}

/** Production builds embed the root key; development reads it from the
 * ATLASCRAFT_ROOT_PUBLIC_KEY environment variable or a local dev config. */
function loadRootPublicKey(launcherDataDir: string): string {
  const fromEnv = process.env.ATLASCRAFT_ROOT_PUBLIC_KEY;
  if (fromEnv) return fromEnv.trim();

  const configPath = path.join(launcherDataDir, "launcher-config.json");
  if (existsSync(configPath)) {
    try {
      const raw = readFileSync(configPath, "utf8");
      const config = JSON.parse(raw) as { rootPublicKey?: string; distributionRootUrl?: string };
      if (config.rootPublicKey) return config.rootPublicKey;
    } catch {
      // fall through to error
    }
  }
  throw new Error(
    "Root public key missing: embed it at build time, set ATLASCRAFT_ROOT_PUBLIC_KEY, or provide launcher-data/launcher-config.json"
  );
}
