import path from "node:path";
import { promises as fs } from "node:fs";
import {
  ReleaseManifestSchema,
  isCompatibleWithHost,
  type ReleaseManifest,
  type Platform,
  type Architecture,
  type DownloadProgress,
} from "@atlascraft/shared";
import type { DistributionProvider } from "@atlascraft/distribution";
import { DistributionError } from "@atlascraft/distribution";
import { HttpDownloader } from "./downloader.js";
import { computeSha256, getFileSize, verifyPackageIntegrity, hasEnoughDiskSpace } from "./verifier.js";
import { extractArchiveSafely, ExtractionError } from "./extractor.js";
import type { InstallationRepository } from "@atlascraft/database";

export interface InstallerPaths {
  /** Root application data directory (AtlasCraft/). */
  dataRoot: string;
  /** installations/ — activated game versions. */
  installationsDir: string;
  /** launcher-data/downloads/ — package cache & staging downloads. */
  downloadsDir: string;
  /** launcher-data/staging/ — extraction staging directories. */
  stagingDir: string;
}

export interface InstallManagerConfig {
  provider: DistributionProvider;
  installations: InstallationRepository;
  paths: InstallerPaths;
  hostPlatform: string;
  hostArchitecture: string;
  /** Extraction budgets. */
  maxPackageBytes?: number;
  maxExtractedBytes?: number;
  maxEntries?: number;
}

export interface InstallOutcome {
  version: string;
  installPath: string;
  executablePath: string;
  bytesDownloaded: number;
  resumed: boolean;
}

/**
 * Orchestrates the full installation workflow (spec §7):
 * staging extraction → validation → activation → registry update, while the
 * previous installation stays untouched until the new one is verified.
 */
export class InstallManager {
  private readonly provider: DistributionProvider;
  private readonly installations: InstallationRepository;
  private readonly paths: InstallerPaths;
  private readonly hostPlatform: string;
  private readonly hostArchitecture: string;
  private readonly downloader: HttpDownloader;

  constructor(config: InstallManagerConfig) {
    this.provider = config.provider;
    this.installations = config.installations;
    this.paths = config.paths;
    this.hostPlatform = config.hostPlatform;
    this.hostArchitecture = config.hostArchitecture;
    this.downloader = new HttpDownloader();
  }

  /** Steps 1–6: resolve + validate the manifest for this host. */
  async resolveManifest(version: string): Promise<ReleaseManifest> {
    const manifest = await this.provider.getManifest(
      version,
      this.hostPlatform as Platform,
      this.hostArchitecture as Architecture
    );
    const parsed = ReleaseManifestSchema.safeParse(manifest);
    if (!parsed.success) {
      throw new DistributionError("Manifest failed final validation", "INVALID_MANIFEST");
    }
    if (!isCompatibleWithHost(parsed.data.platform, parsed.data.architecture, this.hostPlatform as never, this.hostArchitecture as never)) {
      throw new DistributionError("Manifest does not match host", "PLATFORM_INCOMPATIBLE");
    }
    return parsed.data;
  }

  /** Full install workflow for one release version. */
  async install(
    version: string,
    onProgress: (progress: DownloadProgress) => void
  ): Promise<InstallOutcome> {
    const manifest = await this.resolveManifest(version);

    // Step 7: disk space check (package + rough extraction headroom).
    const required = manifest.packageSizeBytes * 4;
    await fs.mkdir(this.paths.dataRoot, { recursive: true });
    if (!(await hasEnoughDiskSpace(this.paths.dataRoot, required, (p) => fs.statfs(p)))) {
      throw new Error(
        `Insufficient disk space: need ~${required} bytes for ${manifest.version}`
      );
    }

    const packagePath = path.join(
      this.paths.downloadsDir,
      `atlascraft-${manifest.version}-${manifest.platform}-${manifest.architecture}.zip`
    );
    await fs.mkdir(this.paths.downloadsDir, { recursive: true });
    await fs.mkdir(this.paths.stagingDir, { recursive: true });

    // Steps 8–10: download (resumable). A completed cached package with the
    // right checksum short-circuits the download.
    let bytesDownloaded = 0;
    let resumed = false;
    if (await this.isValidCachedPackage(packagePath, manifest)) {
      bytesDownloaded = await getFileSize(packagePath);
    } else {
      const result = await this.downloader.download(
        {
          downloadId: `install-${manifest.version}-${manifest.platform}-${manifest.architecture}`,
          label: `AtlasCraft ${manifest.version}`,
          url: manifest.packageUrl,
          destinationPath: packagePath,
          expectedSha256: manifest.packageSha256,
          expectedSizeBytes: manifest.packageSizeBytes,
        },
        onProgress
      );
      bytesDownloaded = result.bytesDownloaded;
      resumed = result.resumed;
    }

    // Steps 11: integrity verification (size + SHA-256).
    const integrity = await verifyPackageIntegrity(
      packagePath,
      manifest.packageSha256,
      manifest.packageSizeBytes
    );
    if (!integrity.valid) {
      await fs.rm(packagePath, { force: true }); // corrupted package rejected, retry later
      throw new Error(`Package verification failed for ${manifest.version}: ${integrity.reason}`);
    }

    // Step 12: extract into a staging directory.
    const stagingPath = path.join(this.paths.stagingDir, `install-${manifest.version}`);
    await fs.rm(stagingPath, { recursive: true, force: true });
    try {
      await extractArchiveSafely(packagePath, stagingPath, {
        maxTotalBytes: manifest.packageSizeBytes * 8,
        maxEntries: 20000,
      });
    } catch (error) {
      await fs.rm(stagingPath, { recursive: true, force: true });
      if (error instanceof ExtractionError) throw error;
      throw new Error(`Extraction failed: ${(error as Error).message}`);
    }

    // Step 13: validate the extracted installation layout.
    const executablePath = path.join(stagingPath, manifest.installationLayout.executablePath);
    await fs.access(executablePath);
    for (const required of manifest.installationLayout.requiredPaths) {
      if (required.includes("..")) {
        throw new ExtractionError(`Unsafe required path in manifest: ${required}`, "PATH_TRAVERSAL");
      }
      await fs.access(path.join(stagingPath, required));
    }

    // Steps 14–16: activate safely — the previous install stays intact until
    // the staging directory is renamed into place.
    const installPath = path.join(this.paths.installationsDir, manifest.version);
    await fs.mkdir(path.dirname(installPath), { recursive: true });
    const previousPath = `${installPath}.previous`;
    let hadPrevious = false;
    try {
      await fs.rm(previousPath, { recursive: true, force: true });
      await fs.rename(installPath, previousPath);
      hadPrevious = true;
    } catch {
      // no previous installation
    }
    try {
      await fs.rename(stagingPath, installPath);
    } catch (error) {
      if (hadPrevious) await fs.rename(previousPath, installPath);
      throw error;
    }
    await fs.rm(previousPath, { recursive: true, force: true });

    this.installations.upsert(
      {
        version: manifest.version,
        platform: manifest.platform,
        architecture: manifest.architecture,
        installPath,
        executablePath,
        status: "installed",
        installedAt: new Date().toISOString(),
      },
      JSON.stringify(manifest)
    );

    return {
      version: manifest.version,
      installPath,
      executablePath,
      bytesDownloaded,
      resumed,
    };
  }

  /** Removes an installed version (worlds live outside, so they are safe). */
  async removeInstallation(version: string): Promise<void> {
    const record = this.installations.list().find((r) => r.version === version);
    if (!record) throw new Error(`Unknown installation: ${version}`);
    await fs.rm(record.installPath, { recursive: true, force: true });
    this.installations.remove(version);
  }

  /** Startup recovery: clear leftover staging directories from interrupted installs. */
  async recoverInterrupted(): Promise<number> {
    await fs.mkdir(this.paths.stagingDir, { recursive: true });
    let cleaned = 0;
    for (const entry of await fs.readdir(this.paths.stagingDir)) {
      await fs.rm(path.join(this.paths.stagingDir, entry), { recursive: true, force: true });
      cleaned++;
    }
    return cleaned;
  }

  private async isValidCachedPackage(packagePath: string, manifest: ReleaseManifest): Promise<boolean> {
    try {
      const result = await verifyPackageIntegrity(packagePath, manifest.packageSha256, manifest.packageSizeBytes);
      return result.valid;
    } catch {
      return false;
    }
  }
}

// Re-exports for convenience
export { computeSha256, verifyPackageIntegrity };
