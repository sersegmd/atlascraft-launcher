import path from "node:path";
import { compareVersions, checkProtocolCompatibility } from "@atlascraft/shared";
import { DistributionError } from "./provider.js";
import type { ReleaseCatalog, ReleaseEntry } from "@atlascraft/shared";

/**
 * Resolves release manifest URLs using the platform/architecture-specific
 * directory structure (Addendum §1.2):
 *
 *   releases/stable/{version}/{platform}/{architecture}.json
 *
 * The catalog entry's manifestPathTemplate may override the default pattern
 * with `{version}`, `{platform}` and `{architecture}` placeholders.
 */
export function defaultManifestPath(
  version: string,
  platform: string,
  architecture: string
): string {
  return `releases/stable/${encodeURIComponent(version)}/${platform}/${architecture}.json`;
}

export function resolveManifestUrl(
  distributionRootUrl: string,
  entry: Pick<ReleaseEntry, "manifestPathTemplate"> | undefined,
  version: string,
  platform: string,
  architecture: string
): string {
  const template = entry?.manifestPathTemplate?.trim()
    ? entry.manifestPathTemplate
    : defaultManifestPath(version, platform, architecture);
  const relative = template
    .replaceAll("{version}", encodeURIComponent(version))
    .replaceAll("{platform}", platform)
    .replaceAll("{architecture}", architecture);
  const root = distributionRootUrl.endsWith("/") ? distributionRootUrl : `${distributionRootUrl}/`;
  return new URL(relative, root).toString();
}

/** Finds a release entry by exact version, or the latest when version is omitted. */
export function selectReleaseEntry(
  catalog: ReleaseCatalog,
  version?: string
): ReleaseEntry {
  if (version) {
    const entry = catalog.releases.find((r) => r.version === version);
    if (!entry) {
      throw new DistributionError(`Release ${version} not found in catalog`, "RELEASE_NOT_FOUND");
    }
    return entry;
  }
  const entry = catalog.releases.find((r) => r.version === catalog.latestVersion);
  if (!entry) {
    throw new DistributionError(
      `Catalog latestVersion ${catalog.latestVersion} has no matching release entry`,
      "CATALOG_INCONSISTENT"
    );
  }
  return entry;
}

/**
 * Picks the newest compatible release from the catalog given installed
 * versions and a compatibility predicate (platform-specific artifacts are
 * resolved later through manifests).
 */
export function pickLatestCompatibleRelease(
  catalog: ReleaseCatalog,
  installedVersions: string[]
): ReleaseEntry | null {
  const sorted = [...catalog.releases].sort((a, b) => compareVersions(b.version, a.version));
  return sorted.find((r) => !installedVersions.includes(r.version)) ?? null;
}

/**
 * Catalog-level protocol compatibility check. A catalog written for a newer
 * protocol version requires a launcher update before it can be consumed.
 */
export function assertCatalogProtocolCompatible(catalog: ReleaseCatalog): void {
  const result = checkProtocolCompatibility(catalog.version);
  if (!result.compatible) {
    throw new DistributionError(result.reason ?? "Protocol incompatible", "PROTOCOL_TOO_NEW");
  }
}

/** Normalizes a version string into a safe directory name. */
export function versionDirectoryName(version: string): string {
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(version)) {
    throw new DistributionError(`Unsafe version identifier: ${version}`, "UNSAFE_VERSION");
  }
  return path.normalize(version) === version && !version.includes("..")
    ? version
    : (() => {
        throw new DistributionError(`Unsafe version identifier: ${version}`, "UNSAFE_VERSION");
      })();
}
