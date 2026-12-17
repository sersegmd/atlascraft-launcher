import { describe, it, expect } from "vitest";
import {
  resolveManifestUrl,
  selectReleaseEntry,
  assertCatalogProtocolCompatible,
  versionDirectoryName,
  pickLatestCompatibleRelease,
} from "@atlascraft/distribution";
import { compareVersions, checkProtocolCompatibility, satisfiesMinimumLauncherVersion } from "@atlascraft/shared";
import { DistributionError } from "@atlascraft/distribution";

const catalog = {
  gameId: "atlascraft",
  channel: "stable" as const,
  latestVersion: "1.2.0",
  version: 1,
  releases: [
    { version: "1.0.0", releaseDate: "", releaseNotes: "", manifestPathTemplate: "" },
    { version: "1.2.0", releaseDate: "", releaseNotes: "", manifestPathTemplate: "" },
    { version: "1.1.0", releaseDate: "", releaseNotes: "", manifestPathTemplate: "" },
  ],
};

describe("manifest resolution", () => {
  it("builds per-platform/architecture manifest URLs", () => {
    const url = resolveManifestUrl(
      "https://updates.example.com/",
      undefined,
      "1.0.0",
      "windows",
      "arm64"
    );
    expect(url).toBe("https://updates.example.com/releases/stable/1.0.0/windows/arm64.json");
  });

  it("honors catalog manifestPathTemplate", () => {
    const url = resolveManifestUrl(
      "https://updates.example.com/",
      { manifestPathTemplate: "manifests/{version}/{platform}-{architecture}.json" },
      "2.0.0",
      "linux",
      "x64"
    );
    expect(url).toBe("https://updates.example.com/manifests/2.0.0/linux-x64.json");
  });
});

describe("release selection", () => {
  it("finds an exact version", () => {
    expect(selectReleaseEntry(catalog, "1.1.0").version).toBe("1.1.0");
  });

  it("rejects unknown versions", () => {
    expect(() => selectReleaseEntry(catalog, "9.9.9")).toThrow(DistributionError);
  });

  it("picks newest uninstalled release", () => {
    const entry = pickLatestCompatibleRelease(catalog, ["1.2.0", "1.1.0"]);
    expect(entry?.version).toBe("1.0.0");
  });
});

describe("version utilities", () => {
  it("compares semver-ish versions", () => {
    expect(compareVersions("1.2.0", "1.2.0")).toBe(0);
    expect(compareVersions("1.10.0", "1.9.0")).toBeGreaterThan(0);
    expect(compareVersions("0.9.1", "1.0.0")).toBeLessThan(0);
  });

  it("enforces minimum launcher version", () => {
    expect(satisfiesMinimumLauncherVersion("1.2.0", "1.2.0")).toBe(true);
    expect(satisfiesMinimumLauncherVersion("1.2.0", "1.0.0")).toBe(false);
  });

  it("checks protocol compatibility", () => {
    expect(checkProtocolCompatibility(1).compatible).toBe(true);
    expect(checkProtocolCompatibility(2).compatible).toBe(false);
  });
});

describe("catalog protocol guard", () => {
  it("accepts compatible catalogs", () => {
    expect(() => assertCatalogProtocolCompatible(catalog)).not.toThrow();
  });

  it("rejects catalogs from a newer protocol", () => {
    expect(() =>
      assertCatalogProtocolCompatible({ ...catalog, version: 2 })
    ).toThrow(DistributionError);
  });
});

describe("version directory safety", () => {
  it("accepts clean versions and rejects traversal", () => {
    expect(versionDirectoryName("1.0.0")).toBe("1.0.0");
    expect(() => versionDirectoryName("../evil")).toThrow(DistributionError);
    expect(() => versionDirectoryName("1.0.0/..")).toThrow(DistributionError);
  });
});
