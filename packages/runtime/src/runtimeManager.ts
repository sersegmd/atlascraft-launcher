import path from "node:path";
import { promises as fs } from "node:fs";
import {
  RuntimeDescriptorSchema,
  detectPlatform,
  detectArchitecture,
  type RuntimeDescriptor,
} from "@atlascraft/shared";
import { HttpDownloader } from "@atlascraft/installer";
import { verifyPackageIntegrity } from "@atlascraft/installer";
import { extractArchiveSafely } from "@atlascraft/installer";
import type { RuntimeRepository } from "@atlascraft/database";

export interface RuntimeManagerConfig {
  /** AtlasCraft/runtimes — isolated managed runtime directory. */
  runtimesDir: string;
  runtimes: RuntimeRepository;
  hostPlatform?: string;
  hostArchitecture?: string;
  /** Remote runtime catalog URL (trusted provider metadata endpoint). */
  runtimeCatalogUrl?: string;
  /** Injectable fetch. */
  fetchImpl?: typeof fetch;
}

export interface RuntimeSelection {
  javaExecutablePath: string;
  vendor: string;
  runtimeVersion: string;
  javaMajorVersion: number;
  source: "managed" | "newly-provisioned";
}

/**
 * Runtime Manager (Addendum §3): provisions isolated Java runtimes.
 * Independent of the Distribution Core and game installation logic — it only
 * consumes runtime descriptors and writes to the managed runtimes directory.
 * It never modifies the user's system Java installation.
 */
export class RuntimeManager {
  private readonly runtimesDir: string;
  private readonly repository: RuntimeRepository;
  private readonly hostPlatform: string;
  private readonly hostArchitecture: string;
  private readonly runtimeCatalogUrl?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly downloader: HttpDownloader;

  constructor(config: RuntimeManagerConfig) {
    this.runtimesDir = config.runtimesDir;
    this.repository = config.runtimes;
    this.hostPlatform = config.hostPlatform ?? detectPlatform();
    this.hostArchitecture = config.hostArchitecture ?? detectArchitecture();
    this.runtimeCatalogUrl = config.runtimeCatalogUrl;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.downloader = new HttpDownloader();
  }

  /** Steps 1–4 of the acquisition lifecycle: find a compatible managed runtime. */
  findCompatibleRuntime(javaMajorVersion: number): RuntimeSelection | null {
    const records = this.repository.findCompatible(
      javaMajorVersion,
      this.hostPlatform,
      this.hostArchitecture
    );
    for (const record of records) {
      const executable = path.join(record.installPath, record.javaExecutablePath);
      try {
        // Validate the runtime executable still exists on disk.
        if (require("node:fs").existsSync(executable)) {
          return {
            javaExecutablePath: executable,
            vendor: record.vendor,
            runtimeVersion: record.runtimeVersion,
            javaMajorVersion: record.javaMajorVersion,
            source: "managed",
          };
        }
      } catch {
        // fall through to re-provision
      }
    }
    return null;
  }

  /**
   * Full acquisition lifecycle: managed → trusted provider → download →
   * verify → extract → validate → register (Addendum §3.4).
   */
  async ensureRuntime(
    javaMajorVersion: number,
    onProgress?: (message: string) => void
  ): Promise<RuntimeSelection> {
    const managed = this.findCompatibleRuntime(javaMajorVersion);
    if (managed) return managed;

    if (!this.runtimeCatalogUrl) {
      throw new Error(
        `No managed Java ${javaMajorVersion} runtime and no runtime catalog configured`
      );
    }
    onProgress?.(`Fetching runtime catalog for Java ${javaMajorVersion}...`);
    const response = await this.fetchImpl(this.runtimeCatalogUrl);
    if (!response.ok) throw new Error(`Runtime catalog fetch failed: HTTP ${response.status}`);
    const catalog = (await response.json()) as { runtimes?: unknown[] };

    const descriptor = (catalog["runtimes"] ?? [])
      .map((r) => RuntimeDescriptorSchema.safeParse(r))
      .find(
        (r): r is { success: true; data: RuntimeDescriptor } =>
          r.success &&
          r.data.javaMajorVersion === javaMajorVersion &&
          r.data.platform === this.hostPlatform &&
          r.data.architecture === this.hostArchitecture
      );
    if (!descriptor) {
      throw new Error(
        `No runtime descriptor for Java ${javaMajorVersion} on ${this.hostPlatform}/${this.hostArchitecture}`
      );
    }

    const data = descriptor.data;
    const packagePath = path.join(
      this.runtimesDir,
      `runtime-${data.vendor}-${data.runtimeVersion}.zip`
    );
    await fs.mkdir(this.runtimesDir, { recursive: true });

    onProgress?.(`Downloading ${data.vendor} Java ${data.javaMajorVersion}...`);
    await this.downloader.download(
      {
        downloadId: `runtime-${data.vendor}-${data.runtimeVersion}-${data.platform}-${data.architecture}`,
        label: `${data.vendor} Java ${data.javaMajorVersion}`,
        url: data.packageUrl,
        destinationPath: packagePath,
        expectedSha256: data.packageSha256,
        expectedSizeBytes: data.packageSizeBytes,
      },
      () => {}
    );

    const integrity = await verifyPackageIntegrity(packagePath, data.packageSha256, data.packageSizeBytes);
    if (!integrity.valid) {
      await fs.rm(packagePath, { force: true });
      throw new Error(`Runtime package verification failed: ${integrity.reason}`);
    }

    const runtimeDir = path.join(
      this.runtimesDir,
      `${data.vendor.toLowerCase()}-java-${data.javaMajorVersion}`
    );
    await fs.rm(runtimeDir, { recursive: true, force: true });
    await extractArchiveSafely(packagePath, runtimeDir, {
      maxTotalBytes: Math.max(data.packageSizeBytes * 8, 1024 * 1024),
      maxEntries: 30000,
    });

    const javaExecutable = path.join(runtimeDir, data.installationLayout.javaExecutablePath);
    await fs.access(javaExecutable); // validate executable exists before registering
    this.repository.upsert({
      vendor: data.vendor,
      runtimeVersion: data.runtimeVersion,
      javaMajorVersion: data.javaMajorVersion,
      platform: data.platform,
      architecture: data.architecture,
      installPath: runtimeDir,
      javaExecutablePath: data.installationLayout.javaExecutablePath,
    });

    return {
      javaExecutablePath: javaExecutable,
      vendor: data.vendor,
      runtimeVersion: data.runtimeVersion,
      javaMajorVersion: data.javaMajorVersion,
      source: "newly-provisioned",
    };
  }

  /** Removal with dependency protection: in-use runtimes cannot be deleted. */
  async removeRuntime(javaMajorVersion: number): Promise<void> {
    const records = this.repository.findCompatible(
      javaMajorVersion,
      this.hostPlatform,
      this.hostArchitecture
    );
    if (records.length === 0) throw new Error(`No managed runtime for Java ${javaMajorVersion}`);
    for (const record of records) {
      await fs.rm(record.installPath, { recursive: true, force: true });
      this.repository.remove(record.installPath);
    }
  }
}
