import type { LauncherDatabase } from "./sqlite.js";
import type { DownloadStateRecord, DownloadState } from "@atlascraft/shared";

/* ----------------------------- Settings ---------------------------- */

export class SettingsRepository {
  constructor(private readonly db: LauncherDatabase) {}

  get(key: string): string | null {
    const row = this.db.get<{ value: string }>(
      "SELECT value FROM launcher_settings WHERE key = ?",
      key
    );
    return row?.value ?? null;
  }

  set(key: string, value: string): void {
    this.db.run(
      `INSERT INTO launcher_settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      key,
      value
    );
  }

  getAll(): Record<string, string> {
    const rows = this.db.all<{ key: string; value: string }>(
      "SELECT key, value FROM launcher_settings"
    );
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }
}

/* --------------------------- Installations -------------------------- */

export interface InstallationRecord {
  version: string;
  platform: string;
  architecture: string;
  installPath: string;
  executablePath: string;
  status: "installing" | "installed" | "broken";
  installedAt: string;
}

export class InstallationRepository {
  constructor(private readonly db: LauncherDatabase) {}

  upsert(record: InstallationRecord, manifestJson: string): void {
    this.db.run(
      `INSERT INTO installations (version, platform, architecture, install_path, executable_path, status, installed_at, manifest_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(version) DO UPDATE SET
         platform = excluded.platform,
         architecture = excluded.architecture,
         install_path = excluded.install_path,
         executable_path = excluded.executable_path,
         status = excluded.status,
         installed_at = excluded.installed_at,
         manifest_json = excluded.manifest_json`,
      record.version,
      record.platform,
      record.architecture,
      record.installPath,
      record.executablePath,
      record.status,
      record.installedAt,
      manifestJson
    );
  }

  getManifestJson(version: string): string | undefined {
    return this.db.get<{ manifest_json: string }>(
      "SELECT manifest_json FROM installations WHERE version = ?",
      version
    )?.manifest_json;
  }

  list(): InstallationRecord[] {
    return this.db
      .all<Record<string, unknown>>(
        "SELECT version, platform, architecture, install_path, executable_path, status, installed_at FROM installations ORDER BY installed_at DESC"
      )
      .map((r) => ({
        version: r["version"] as string,
        platform: r["platform"] as string,
        architecture: r["architecture"] as string,
        installPath: r["install_path"] as string,
        executablePath: r["executable_path"] as string,
        status: r["status"] as InstallationRecord["status"],
        installedAt: r["installed_at"] as string,
      }));
  }

  setStatus(version: string, status: InstallationRecord["status"]): void {
    this.db.run("UPDATE installations SET status = ? WHERE version = ?", status, version);
  }

  remove(version: string): void {
    this.db.run("DELETE FROM installations WHERE version = ?", version);
  }
}

/* ----------------------------- Downloads ---------------------------- */

export class DownloadRepository {
  constructor(private readonly db: LauncherDatabase) {}

  upsertState(record: DownloadStateRecord): void {
    this.db.run(
      `INSERT INTO downloads (id, label, artifact_url, destination_path, expected_size_bytes, expected_sha256, downloaded_bytes, etag, last_modified, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE((SELECT created_at FROM downloads WHERE id = ?), ?), ?)
       ON CONFLICT(id) DO UPDATE SET
         label = excluded.label,
         downloaded_bytes = excluded.downloaded_bytes,
         etag = excluded.etag,
         last_modified = excluded.last_modified,
         state = excluded.state,
         updated_at = excluded.updated_at`,
      record.downloadId,
      record.label,
      record.artifactUrl,
      record.destinationPath,
      record.expectedSizeBytes,
      record.expectedSha256,
      record.downloadedBytes,
      record.etag,
      record.lastModified,
      record.state,
      record.downloadId,
      record.updatedAt,
      record.updatedAt
    );
  }

  get(downloadId: string): DownloadStateRecord | undefined {
    const r = this.db.get<Record<string, unknown>>("SELECT * FROM downloads WHERE id = ?", downloadId);
    if (!r) return undefined;
    return {
      downloadId: r["id"] as string,
      label: r["label"] as string,
      artifactUrl: r["artifact_url"] as string,
      destinationPath: r["destination_path"] as string,
      expectedSizeBytes: r["expected_size_bytes"] as number | null,
      expectedSha256: r["expected_sha256"] as string | null,
      downloadedBytes: r["downloaded_bytes"] as number,
      etag: r["etag"] as string | null,
      lastModified: r["last_modified"] as string | null,
      partialFilePath: r["destination_path"] as string,
      state: r["state"] as DownloadState,
      updatedAt: r["updated_at"] as string,
    };
  }

  /** Incomplete downloads, for recovery on startup. */
  listIncomplete(): DownloadStateRecord[] {
    return this.db
      .all<Record<string, unknown>>(
        `SELECT * FROM downloads WHERE state IN ('queued','downloading','paused','verifying') ORDER BY created_at DESC`
      )
      .map((r) => ({
        downloadId: r["id"] as string,
        label: r["label"] as string,
        artifactUrl: r["artifact_url"] as string,
        destinationPath: r["destination_path"] as string,
        expectedSizeBytes: r["expected_size_bytes"] as number | null,
        expectedSha256: r["expected_sha256"] as string | null,
        downloadedBytes: r["downloaded_bytes"] as number,
        etag: r["etag"] as string | null,
        lastModified: r["last_modified"] as string | null,
        partialFilePath: r["destination_path"] as string,
        state: r["state"] as DownloadState,
        updatedAt: r["updated_at"] as string,
      }));
  }

  listHistory(limit = 50): DownloadStateRecord[] {
    return this.db
      .all<Record<string, unknown>>(
        "SELECT * FROM downloads ORDER BY updated_at DESC LIMIT ?",
        limit
      )
      .slice(0, limit)
      .map((r) => ({
        downloadId: r["id"] as string,
        label: r["label"] as string,
        artifactUrl: r["artifact_url"] as string,
        destinationPath: r["destination_path"] as string,
        expectedSizeBytes: r["expected_size_bytes"] as number | null,
        expectedSha256: r["expected_sha256"] as string | null,
        downloadedBytes: r["downloaded_bytes"] as number,
        etag: r["etag"] as string | null,
        lastModified: r["last_modified"] as string | null,
        partialFilePath: r["destination_path"] as string,
        state: r["state"] as DownloadState,
        updatedAt: r["updated_at"] as string,
      }));
  }

  setState(downloadId: string, state: DownloadState, downloadedBytes?: number): void {
    if (downloadedBytes !== undefined) {
      this.db.run(
        "UPDATE downloads SET state = ?, downloaded_bytes = ?, updated_at = ? WHERE id = ?",
        state,
        downloadedBytes,
        new Date().toISOString(),
        downloadId
      );
    } else {
      this.db.run(
        "UPDATE downloads SET state = ?, updated_at = ? WHERE id = ?",
        state,
        new Date().toISOString(),
        downloadId
      );
    }
  }
}

/* ------------------------------ Worlds ------------------------------ */

export interface WorldRecord {
  id: number;
  name: string;
  folderPath: string;
  sizeBytes: number;
  createdAt: string;
  lastPlayedAt: string | null;
}

export class WorldRepository {
  constructor(private readonly db: LauncherDatabase) {}

  upsert(world: { name: string; folderPath: string; sizeBytes: number }): void {
    this.db.run(
      `INSERT INTO worlds (name, folder_path, size_bytes, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET folder_path = excluded.folder_path, size_bytes = excluded.size_bytes`,
      world.name,
      world.folderPath,
      world.sizeBytes,
      new Date().toISOString()
    );
  }

  list(): WorldRecord[] {
    return this.db
      .all<Record<string, unknown>>("SELECT * FROM worlds ORDER BY name")
      .map((r) => ({
        id: r["id"] as number,
        name: r["name"] as string,
        folderPath: r["folder_path"] as string,
        sizeBytes: r["size_bytes"] as number,
        createdAt: r["created_at"] as string,
        lastPlayedAt: r["last_played_at"] as string | null,
      }));
  }

  remove(name: string): void {
    this.db.run("DELETE FROM worlds WHERE name = ?", name);
  }
}

/* ------------------------- Launch history --------------------------- */

export interface LaunchHistoryRecord {
  version: string;
  launchedAt: string;
  exitCode: number | null;
  exitReason: string | null;
  runtimeType: string;
  runtimeDetails: string;
}

export class LaunchHistoryRepository {
  constructor(private readonly db: LauncherDatabase) {}

  add(record: Omit<LaunchHistoryRecord, "launchedAt">): number {
    const result = this.db.run(
      "INSERT INTO launch_history (version, launched_at, exit_code, exit_reason, runtime_type, runtime_details) VALUES (?, ?, ?, ?, ?, ?)",
      record.version,
      new Date().toISOString(),
      record.exitCode,
      record.exitReason,
      record.runtimeType,
      record.runtimeDetails
    );
    return Number(result.lastInsertRowid);
  }

  complete(id: number, exitCode: number, exitReason: string): void {
    this.db.run(
      "UPDATE launch_history SET exit_code = ?, exit_reason = ? WHERE id = ?",
      exitCode,
      exitReason,
      id
    );
  }

  list(limit = 50): LaunchHistoryRecord[] {
    return this.db
      .all<Record<string, unknown>>(
        "SELECT version, launched_at, exit_code, exit_reason, runtime_type, runtime_details FROM launch_history ORDER BY launched_at DESC LIMIT ?",
        limit
      )
      .map((r) => ({
        version: r["version"] as string,
        launchedAt: r["launched_at"] as string,
        exitCode: r["exit_code"] as number | null,
        exitReason: r["exit_reason"] as string | null,
        runtimeType: r["runtime_type"] as string,
        runtimeDetails: r["runtime_details"] as string,
      }));
  }
}

/* ------------------------------ Runtimes ----------------------------- */

export interface RuntimeRecord {
  vendor: string;
  runtimeVersion: string;
  javaMajorVersion: number;
  platform: string;
  architecture: string;
  installPath: string;
  javaExecutablePath: string;
}

export class RuntimeRepository {
  constructor(private readonly db: LauncherDatabase) {}

  upsert(record: RuntimeRecord): void {
    this.db.run(
      `INSERT INTO runtimes (vendor, runtime_version, java_major_version, platform, architecture, install_path, java_executable_path, installed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(install_path) DO UPDATE SET java_executable_path = excluded.java_executable_path`,
      record.vendor,
      record.runtimeVersion,
      record.javaMajorVersion,
      record.platform,
      record.architecture,
      record.installPath,
      record.javaExecutablePath,
      new Date().toISOString()
    );
  }

  /** Managed runtimes compatible with a required Java major version. */
  findCompatible(javaMajorVersion: number, platform: string, architecture: string): RuntimeRecord[] {
    return this.db
      .all<Record<string, unknown>>(
        `SELECT vendor, runtime_version, java_major_version, platform, architecture, install_path, java_executable_path
         FROM runtimes
         WHERE java_major_version = ? AND platform = ? AND architecture = ?`,
        javaMajorVersion,
        platform,
        architecture
      )
      .map((r) => ({
        vendor: r["vendor"] as string,
        runtimeVersion: r["runtime_version"] as string,
        javaMajorVersion: r["java_major_version"] as number,
        platform: r["platform"] as string,
        architecture: r["architecture"] as string,
        installPath: r["install_path"] as string,
        javaExecutablePath: r["java_executable_path"] as string,
      }));
  }

  /** Game versions still referencing a runtime must block its removal. */
  isInUse(installPath: string): boolean {
    const row = this.db.get<{ count: number | bigint }>(
      `SELECT COUNT(*) AS count FROM installations
       WHERE json_extract(manifest_json, '$.launchDescriptor.runtimeType') = 'java'
         AND install_path IS NOT NULL AND status = 'installed'`
    );
    return (row?.count ?? 0) > 0 && this.db
      .all("SELECT 1 FROM runtimes WHERE install_path = ?", installPath).length > 0;
  }

  remove(installPath: string): void {
    this.db.run("DELETE FROM runtimes WHERE install_path = ?", installPath);
  }

  list(): RuntimeRecord[] {
    return this.db
      .all<Record<string, unknown>>(
        "SELECT vendor, runtime_version, java_major_version, platform, architecture, install_path, java_executable_path FROM runtimes ORDER BY java_major_version"
      )
      .map((r) => ({
        vendor: r["vendor"] as string,
        runtimeVersion: r["runtime_version"] as string,
        javaMajorVersion: r["java_major_version"] as number,
        platform: r["platform"] as string,
        architecture: r["architecture"] as string,
        installPath: r["install_path"] as string,
        javaExecutablePath: r["java_executable_path"] as string,
      }));
  }
}
