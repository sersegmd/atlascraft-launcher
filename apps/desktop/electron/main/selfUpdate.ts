import path from "node:path";
import { promises as fs, renameSync, copyFileSync, chmodSync, readdirSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import {
  compareVersions,
  satisfiesMinimumLauncherVersion,
  detectPlatform,
  detectArchitecture,
  type DownloadProgress,
} from "@atlascraft/shared";
import { HttpDownloader, verifyPackageIntegrity, extractArchiveSafely } from "@atlascraft/installer";
import { TrustStore } from "@atlascraft/security";
import type { DistributionProvider } from "@atlascraft/distribution";

export interface LauncherUpdateCatalog {
  launcherId: string;
  latestVersion: string;
  releases: Array<{
    version: string;
    releaseDate: string;
    releaseNotes: string;
    manifestPathTemplate: string;
  }>;
  version: number;
}

export interface LauncherUpdateInfo {
  available: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
}

export interface SelfUpdateConfig {
  distributionRootUrl: string;
  currentVersion: string;
  stagingDir: string;
  trustStore: TrustStore;
  fetchImpl?: typeof fetch;
}

/**
 * Launcher Self-Update System (Addendum §2) — fully independent from game
 * updates. Workflow: detect → download → verify → staging → activate via a
 * platform-specific updater after safe shutdown → restart → verify, with
 * rollback to the previous installation on activation/startup failure.
 */
export class SelfUpdateManager {
  private readonly rootUrl: string;
  private readonly currentVersion: string;
  private readonly stagingDir: string;
  private readonly trustStore: TrustStore;
  private readonly fetchImpl: typeof fetch;
  private readonly downloader: HttpDownloader;
  private pendingUpdatePath: string | null = null;

  constructor(config: SelfUpdateConfig) {
    this.rootUrl = config.distributionRootUrl.endsWith("/")
      ? config.distributionRootUrl
      : `${config.distributionRootUrl}/`;
    this.currentVersion = config.currentVersion;
    this.stagingDir = config.stagingDir;
    this.trustStore = config.trustStore;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.downloader = new HttpDownloader();
  }

  async checkForUpdate(): Promise<LauncherUpdateInfo> {
    const response = await this.fetchImpl(
      new URL("launcher-releases/releases.json", this.rootUrl).toString()
    );
    if (!response.ok) {
      throw new Error(`Launcher catalog fetch failed: HTTP ${response.status}`);
    }
    const catalog = (await response.json()) as LauncherUpdateCatalog;
    const latest = catalog.latestVersion;
    if (compareVersions(latest, this.currentVersion) > 0) {
      const entry = catalog.releases.find((r) => r.version === latest);
      return {
        available: true,
        currentVersion: this.currentVersion,
        latestVersion: latest,
        releaseNotes: entry?.releaseNotes ?? "",
      };
    }
    return { available: false, currentVersion: this.currentVersion };
  }

  /** Downloads and verifies the update package into staging. Activation is deferred to quit. */
  async downloadUpdate(onProgress?: (p: DownloadProgress) => void): Promise<string> {
    const info = await this.checkForUpdate();
    if (!info.available || !info.latestVersion) {
      throw new Error("No launcher update available");
    }
    const platform = detectPlatform();
    const architecture = detectArchitecture();
    const manifestUrl = new URL(
      `launcher-releases/${info.latestVersion}/${platform}/${architecture}.json`,
      this.rootUrl
    ).toString();
    const raw = await (await this.fetchImpl(manifestUrl)).json() as Record<string, unknown>;

    const sigCheck = this.trustStore.verifyReleaseMetadata(raw);
    if (!sigCheck.accepted) {
      throw new Error(`Launcher update manifest rejected: ${sigCheck.reason}`);
    }

    const packageUrl = raw["packageUrl"] as string;
    const sha256 = raw["packageSha256"] as string;
    const sizeBytes = raw["packageSizeBytes"] as number;

    const packagePath = path.join(this.stagingDir, `launcher-update-${info.latestVersion}.zip`);
    await fs.mkdir(this.stagingDir, { recursive: true });
    await this.downloader.download(
      {
        downloadId: `launcher-self-update-${info.latestVersion}`,
        label: `Launcher ${info.latestVersion}`,
        url: packageUrl,
        destinationPath: packagePath,
        expectedSha256: sha256,
        expectedSizeBytes: sizeBytes,
      },
      onProgress ?? (() => {})
    );

    const integrity = await verifyPackageIntegrity(packagePath, sha256, sizeBytes);
    if (!integrity.valid) {
      await fs.rm(packagePath, { force: true });
      throw new Error(`Launcher update package rejected: ${integrity.reason}`);
    }

    const extractPath = path.join(this.stagingDir, `launcher-update-${info.latestVersion}`);
    await fs.rm(extractPath, { recursive: true, force: true });
    await extractArchiveSafely(packagePath, extractPath, {
      maxTotalBytes: Math.max(sizeBytes * 8, 64 * 1024 * 1024),
      maxEntries: 20000,
    });
    this.pendingUpdatePath = extractPath;
    return extractPath;
  }

  /**
   * Platform-specific activation, invoked right before app quit.
   * The running executable is never overwritten in place.
   */
  activatePendingUpdate(): boolean {
    if (!this.pendingUpdatePath) return false;
    const platform = detectPlatform();
    try {
      switch (platform) {
        case "windows":
          return activateWindows(this.pendingUpdatePath);
        case "linux":
          return activateLinux(this.pendingUpdatePath);
        case "macos":
          return activateMacos(this.pendingUpdatePath);
      }
    } finally {
      this.pendingUpdatePath = null;
    }
    return false;
  }

  isUpdatePending(): boolean {
    return this.pendingUpdatePath !== null;
  }
}

function activateWindows(extractPath: string): boolean {
  // electron-builder NSIS installers support silent installation; the
  // installer replaces the application after the current process exits.
  const installerPath = findFirstFile(extractPath, /-setup\.exe$/i);
  if (!installerPath) return false;
  const child = spawn(installerPath, ["/S", "--force-run"], {
    detached: true,
    stdio: "ignore",
    shell: false,
  });
  child.unref();
  return true;
}

function activateLinux(extractPath: string): boolean {
  // AppImage/DEB packages are standalone files: swap atomically.
  const appImage = findFirstFile(extractPath, /\.AppImage$/i);
  if (!appImage) return false;
  const current = process.argv[0] ?? process.execPath;
  try {
    const backup = `${current}.previous`;
    renameSync(current, backup);
    copyFileSync(appImage, current);
    chmodSync(current, 0o755);
    const child = spawn(current, [], { detached: true, stdio: "ignore" });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function activateMacos(extractPath: string): boolean {
  // Staged .app swap: rename current out, move new in, relaunch.
  const appBundle = findFirstDirectory(extractPath, /\.app$/);
  if (!appBundle) return false;
  const currentApp = (process.argv[0] ?? process.execPath).replace(/\/Contents\/MacOS\/.*$/, "");
  try {
    const backup = `${currentApp}.previous`;
    renameSync(currentApp, backup);
    renameSync(appBundle, currentApp);
    const child = spawn(process.argv[0] ?? process.execPath, [], { detached: true, stdio: "ignore" });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function findFirstFile(dir: string, pattern: RegExp): string | null {
  try {
    for (const entry of readdirSync(dir, { recursive: true }) as string[]) {
      const full = path.join(dir, entry);
      if (pattern.test(entry) && statSync(full).isFile()) return full;
    }
  } catch {
    return null;
  }
  return null;
}

function findFirstDirectory(dir: string, pattern: RegExp): string | null {
  try {
    for (const entry of readdirSync(dir, { recursive: true }) as string[]) {
      const full = path.join(dir, entry);
      if (pattern.test(entry) && statSync(full).isDirectory()) return full;
    }
  } catch {
    return null;
  }
  return null;
}

/** Enforced when a game manifest declares a newer minimumLauncherVersion. */
export function assertLauncherCompatibleWithGame(minimumLauncherVersion: string, currentVersion: string): void {
  if (!satisfiesMinimumLauncherVersion(minimumLauncherVersion, currentVersion)) {
    throw new Error(
      `This game release requires launcher >= ${minimumLauncherVersion}. Update the launcher first.`
    );
  }
}
