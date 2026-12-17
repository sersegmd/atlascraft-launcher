/**
 * Supported platforms and CPU architectures.
 * Kept extensible: adding a future architecture requires adding a
 * string literal here only — the distribution system does not hard-code
 * platform/architecture assumptions in shared logic.
 */
export const PLATFORMS = ["windows", "linux", "macos"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const ARCHITECTURES = ["x64", "arm64"] as const;
export type Architecture = (typeof ARCHITECTURES)[number];

/** Maps Node's process.platform to our Platform union. */
export function detectPlatform(nodePlatform: string = process.platform): Platform {
  switch (nodePlatform) {
    case "win32":
      return "windows";
    case "linux":
      return "linux";
    case "darwin":
      return "macos";
    default:
      throw new Error(`Unsupported host platform: ${nodePlatform}`);
  }
}

/** Maps Node's process.arch to our Architecture union. */
export function detectArchitecture(nodeArch: string = process.arch): Architecture {
  switch (nodeArch) {
    case "x64":
      return "x64";
    case "arm64":
      return "arm64";
    default:
      throw new Error(`Unsupported host architecture: ${nodeArch}`);
  }
}

export interface HostSystemInfo {
  platform: Platform;
  architecture: Architecture;
  osRelease: string;
  totalMemoryBytes: number;
}

export function detectHostSystemInfo(os: {
  release: () => string;
  totalmem: () => number;
}): HostSystemInfo {
  return {
    platform: detectPlatform(),
    architecture: detectArchitecture(),
    osRelease: os.release(),
    totalMemoryBytes: os.totalmem(),
  };
}

/** Checks that a candidate platform/architecture pair matches the host. */
export function isCompatibleWithHost(
  platform: string,
  architecture: string,
  hostPlatform: Platform = detectPlatform(),
  hostArchitecture: Architecture = detectArchitecture()
): boolean {
  return platform === hostPlatform && architecture === hostArchitecture;
}
