import type {
  Platform,
  Architecture,
  ReleaseCatalog,
  ReleaseManifest,
  ArtifactDescriptor,
  DownloadProgress,
} from "@atlascraft/shared";

export interface DistributionProvider {
  /** Fetch and validate the release catalog. */
  getReleaseCatalog(): Promise<ReleaseCatalog>;
  /** Resolve the manifest for an exact version/platform/architecture triple. */
  getManifest(version: string, platform: Platform, architecture: Architecture): Promise<ReleaseManifest>;
  /** Download a release artifact with progress reporting. */
  downloadArtifact(
    artifact: ArtifactDescriptor,
    destination: string,
    onProgress: (progress: DownloadProgress) => void
  ): Promise<void>;
}

export class DistributionError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "DistributionError";
  }
}
