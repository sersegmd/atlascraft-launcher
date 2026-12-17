import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  LauncherDatabase,
  applyMigrations,
  SettingsRepository,
  InstallationRepository,
  DownloadRepository,
  WorldRepository,
  LaunchHistoryRepository,
  RuntimeRepository,
} from "@atlascraft/database";

let db: LauncherDatabase;
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "db-"));
  db = new LauncherDatabase(path.join(dir, "test.sqlite"));
  applyMigrations(db);
});

afterEach(() => {
  db.close();
  rm(dir, { recursive: true, force: true }).catch(() => {});
});

describe("database schema and repositories", () => {
  it("applies migrations exactly once", () => {
    const count = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM schema_migrations")?.n;
    expect(count).toBe(1);
    applyMigrations(db);
    const again = db.get<{ n: number }>("SELECT COUNT(*) AS n FROM schema_migrations")?.n;
    expect(again).toBe(1);
  });

  it("persists settings across reopen", () => {
    const settings = new SettingsRepository(db);
    settings.set("distributionRootUrl", "https://updates.example.com/");
    expect(settings.get("distributionRootUrl")).toBe("https://updates.example.com/");

    const reopened = new LauncherDatabase(path.join(dir, "test.sqlite"));
    const settings2 = new SettingsRepository(reopened);
    expect(settings2.get("distributionRootUrl")).toBe("https://updates.example.com/");
    reopened.close();
  });

  it("tracks installation records", () => {
    const installations = new InstallationRepository(db);
    installations.upsert(
      {
        version: "1.0.0",
        platform: "linux",
        architecture: "x64",
        installPath: "/data/installations/1.0.0",
        executablePath: "/data/installations/1.0.0/bin/atlascraft.sh",
        status: "installed",
        installedAt: new Date().toISOString(),
      },
      JSON.stringify({ launchDescriptor: { runtimeType: "native" } })
    );
    expect(installations.list()).toHaveLength(1);
    expect(installations.getManifestJson("1.0.0")).toContain("launchDescriptor");
    installations.setStatus("1.0.0", "broken");
    expect(installations.list()[0]?.status).toBe("broken");
    installations.remove("1.0.0");
    expect(installations.list()).toHaveLength(0);
  });

  it("records launch history and completion", () => {
    const history = new LaunchHistoryRepository(db);
    const id = history.add({
      version: "1.0.0",
      exitCode: null,
      exitReason: null,
      runtimeType: "native",
      runtimeDetails: "bin/atlascraft.sh",
    });
    history.complete(id, 0, "clean-exit");
    const rows = history.list();
    expect(rows[0]?.exitCode).toBe(0);
    expect(rows[0]?.exitReason).toBe("clean-exit");
  });

  it("stores download state for resume", () => {
    const downloads = new DownloadRepository(db);
    const now = new Date().toISOString();
    downloads.upsertState({
      downloadId: "d1",
      label: "AtlasCraft 1.0.0",
      artifactUrl: "http://localhost/package.zip",
      destinationPath: "/tmp/package.zip",
      expectedSizeBytes: 100,
      expectedSha256: "aa".repeat(32),
      downloadedBytes: 40,
      etag: '"e1"',
      lastModified: null,
      partialFilePath: "/tmp/package.zip.partial",
      state: "paused",
      updatedAt: now,
    });
    const record = downloads.get("d1");
    expect(record?.downloadedBytes).toBe(40);
    expect(record?.etag).toBe('"e1"');
    expect(downloads.listIncomplete()).toHaveLength(1);
    downloads.setState("d1", "completed", 100);
    expect(downloads.get("d1")?.state).toBe("completed");
    expect(downloads.listIncomplete()).toHaveLength(0);
  });

  it("manages worlds and runtimes", () => {
    const worlds = new WorldRepository(db);
    worlds.upsert({ name: "first-steps", folderPath: "/data/user-data/worlds/first-steps", sizeBytes: 1234 });
    expect(worlds.list()).toHaveLength(1);

    const runtimes = new RuntimeRepository(db);
    runtimes.upsert({
      vendor: "Temurin",
      runtimeVersion: "17.0.9",
      javaMajorVersion: 17,
      platform: "linux",
      architecture: "x64",
      installPath: "/data/runtimes/temurin-java-17",
      javaExecutablePath: "bin/java",
    });
    expect(runtimes.findCompatible(17, "linux", "x64")).toHaveLength(1);
    expect(runtimes.findCompatible(21, "linux", "x64")).toHaveLength(0);
  });
});
