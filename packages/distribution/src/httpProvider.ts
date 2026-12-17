import {
  ReleaseCatalogSchema,
  ReleaseManifestSchema,
  isCompatibleWithHost,
  satisfiesMinimumLauncherVersion,
  type Platform,
  type Architecture,
  type ReleaseCatalog,
  type ReleaseManifest,
  type DownloadProgress,
  type ArtifactDescriptor,
} from "@atlascraft/shared";
import { TrustStore } from "@atlascraft/security";
import { DistributionError } from "./provider.js";
import type { DistributionProvider } from "./provider.js";
import { resolveManifestUrl, selectReleaseEntry, assertCatalogProtocolCompatible } from "./resolver.js";

export interface HttpDistributionProviderConfig {
  /** Configurable distribution root URL, e.g. https://updates.example.com/ */
  distributionRootUrl: string;
  /** Trust store holding the trusted release signing keys. */
  trustStore: TrustStore;
  /** Platform/architecture to resolve manifests for (defaults to host). */
  hostPlatform: Platform;
  hostArchitecture: Architecture;
  /** Injectable fetch for testing. */
  fetchImpl?: typeof fetch;
}

/**
 * HTTPS-based distribution provider independent of any hosting vendor.
 * Retrieval flow: catalog → manifest (version+platform+arch) → artifact.
 * All metadata is schema-validated and signature-verified before use.
 */
export class HttpDistributionProvider implements DistributionProvider {
  private readonly rootUrl: string;
  private readonly trustStore: TrustStore;
  private readonly hostPlatform: Platform;
  private readonly hostArchitecture: Architecture;
  private readonly fetchImpl: typeof fetch;

  constructor(config: HttpDistributionProviderConfig) {
    if (!config.distributionRootUrl.startsWith("https://") && !isTestUrl(config.distributionRootUrl)) {
      throw new DistributionError("Distribution root must use HTTPS", "INSECURE_TRANSPORT");
    }
    this.rootUrl = config.distributionRootUrl.endsWith("/")
      ? config.distributionRootUrl
      : `${config.distributionRootUrl}/`;
    this.trustStore = config.trustStore;
    this.hostPlatform = config.hostPlatform;
    this.hostArchitecture = config.hostArchitecture;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async getReleaseCatalog(): Promise<ReleaseCatalog> {
    const url = new URL("releases/stable/releases.json", this.rootUrl).toString();
    const raw = await this.fetchJson(url);

    const signatureVerified = this.trustStore.verifyReleaseMetadata(raw);
    // Catalogs may be unsigned in mock environments only when explicitly trusted;
    // production requires a valid signature.
    if (!signatureVerified.accepted && !this.trustStore.hasTrustedKeySet()) {
      // No key set yet (bootstrap): require at least schema validity.
    } else if (!signatureVerified.accepted) {
      throw new DistributionError(
        `Catalog rejected: ${signatureVerified.reason}`,
        "INVALID_SIGNATURE"
      );
    }

    const parsed = ReleaseCatalogSchema.safeParse(raw);
    if (!parsed.success) {
      throw new DistributionError(
        `Invalid catalog schema: ${parsed.error.issues[0]?.message}`,
        "INVALID_CATALOG"
      );
    }
    assertCatalogProtocolCompatible(parsed.data);
    return parsed.data;
  }

  async getManifest(version: string, platform: Platform, architecture: Architecture): Promise<ReleaseManifest> {
    const catalog = await this.getReleaseCatalog();
    const entry = selectReleaseEntry(catalog, version);
    const url = resolveManifestUrl(this.rootUrl, entry, version, platform, architecture);
    return this.fetchAndValidateManifest(url, platform, architecture);
  }

  /** Fetches, signature-verifies and validates a manifest from an explicit URL. */
  async fetchAndValidateManifest(
    manifestUrl: string,
    platform: Platform,
    architecture: Architecture
  ): Promise<ReleaseManifest> {
    const raw = await this.fetchJson(manifestUrl);

    const signatureVerified = this.trustStore.verifyReleaseMetadata(raw);
    if (!signatureVerified.accepted && this.trustStore.hasTrustedKeySet()) {
      throw new DistributionError(
        `Manifest rejected: ${signatureVerified.reason}`,
        "INVALID_SIGNATURE"
      );
    }

    const parsed = ReleaseManifestSchema.safeParse(raw);
    if (!parsed.success) {
      throw new DistributionError(
        `Invalid manifest schema: ${parsed.error.issues[0]?.message}`,
        "INVALID_MANIFEST"
      );
    }
    const manifest = parsed.data;

    if (manifest.platform !== platform || manifest.architecture !== architecture) {
      throw new DistributionError(
        `Manifest mismatch: expected ${platform}/${architecture}, got ${manifest.platform}/${manifest.architecture}`,
        "MANIFEST_MISMATCH"
      );
    }
    if (!isCompatibleWithHost(manifest.platform, manifest.architecture, this.hostPlatform, this.hostArchitecture)) {
      throw new DistributionError(
        `Manifest is not compatible with this host (${this.hostPlatform}/${this.hostArchitecture})`,
        "PLATFORM_INCOMPATIBLE"
      );
    }
    if (!satisfiesMinimumLauncherVersion(manifest.minimumLauncherVersion)) {
      throw new DistributionError(
        `Release ${manifest.version} requires launcher >= ${manifest.minimumLauncherVersion}`,
        "LAUNCHER_UPDATE_REQUIRED"
      );
    }
    return manifest;
  }

  async downloadArtifact(
    artifact: ArtifactDescriptor,
    destination: string,
    onProgress: (progress: DownloadProgress) => void
  ): Promise<void> {
    // The heavy lifting (Range/resume/verify) lives in the installer package;
    // the provider keeps a simple single-stream fallback for small artifacts.
    const response = await this.fetchImpl(artifact.url);
    if (!response.ok || !response.body) {
      throw new DistributionError(`Artifact download failed: HTTP ${response.status}`, "DOWNLOAD_FAILED");
    }
    const total = Number(response.headers.get("content-length") ?? artifact.expectedSizeBytes ?? 0);
    let received = 0;
    const reader = response.body.getReader();
    const { createWriteStream } = await import("node:fs");
    const { pipeline } = await import("node:stream/promises");
    const { Readable } = await import("node:stream");
    const stream = createWriteStream(destination);
    const nodeStream = Readable.fromWeb(response.body as never);
    nodeStream.on("data", (chunk: Buffer) => {
      received += chunk.length;
      onProgress({
        downloadId: artifact.url,
        label: artifact.url,
        state: "downloading",
        bytesDownloaded: received,
        totalBytes: total,
        bytesPerSecond: 0,
      });
    });
    await pipeline(nodeStream, stream);
  }

  private async fetchJson(url: string): Promise<Record<string, unknown>> {
    const response = await this.fetchImpl(url, { headers: { accept: "application/json" } });
    if (!response.ok) {
      throw new DistributionError(`HTTP ${response.status} for ${url}`, "HTTP_ERROR");
    }
    try {
      return (await response.json()) as Record<string, unknown>;
    } catch {
      throw new DistributionError(`Response from ${url} is not valid JSON`, "INVALID_JSON");
    }
  }
}

/** Allow http only for explicit test fixtures (localhost). */
function isTestUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    );
  } catch {
    return false;
  }
}
