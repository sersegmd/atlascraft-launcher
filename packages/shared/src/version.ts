/**
 * The three independent version identities maintained by the launcher:
 *  - Game version           (e.g. 1.0.0)
 *  - Launcher version       (e.g. 1.2.0)
 *  - Distribution protocol version (e.g. 1)
 * They evolve independently (Addendum §6).
 */
export const DISTRIBUTION_PROTOCOL_VERSION = 1;

/** Launcher application version (single source of truth for metadata). */
export const LAUNCHER_VERSION = "1.0.0";

/** Compares two dotted numeric version strings. Returns <0, 0 or >0. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".");
  const pb = b.split(".");
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = Number.parseInt(pa[i] ?? "0", 10);
    const nb = Number.parseInt(pb[i] ?? "0", 10);
    if (!Number.isFinite(na) || !Number.isFinite(nb)) {
      throw new Error(`Invalid version component in "${a}" vs "${b}"`);
    }
    if (na !== nb) return na < nb ? -1 : 1;
  }
  return 0;
}

/** True when the installed launcher satisfies the manifest's minimum requirement. */
export function satisfiesMinimumLauncherVersion(
  minimumLauncherVersion: string,
  installedLauncherVersion: string = LAUNCHER_VERSION
): boolean {
  return compareVersions(installedLauncherVersion, minimumLauncherVersion) >= 0;
}

export interface ProtocolCompatibility {
  compatible: boolean;
  reason?: string;
}

/**
 * Validates that metadata written for a given distribution protocol
 * version can be consumed by this launcher.
 */
export function checkProtocolCompatibility(
  metadataProtocolVersion: number,
  launcherProtocolVersion: number = DISTRIBUTION_PROTOCOL_VERSION
): ProtocolCompatibility {
  if (metadataProtocolVersion > launcherProtocolVersion) {
    return {
      compatible: false,
      reason: `Metadata protocol v${metadataProtocolVersion} requires a newer launcher (understands v${launcherProtocolVersion}).`,
    };
  }
  return { compatible: true };
}
