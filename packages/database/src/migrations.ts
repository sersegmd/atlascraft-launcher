import type { LauncherDatabase } from "./sqlite.js";

export interface Migration {
  id: number;
  name: string;
  sql: string;
}

/**
 * Ordered schema migrations, tracked in schema_migrations.
 * Tables per spec §9: installations, installed_versions, launcher_settings,
 * downloads, worlds, backups, launch_history (+ runtimes for managed Java).
 */
export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: "initial-schema",
    sql: `
      CREATE TABLE IF NOT EXISTS installations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        version TEXT NOT NULL UNIQUE,
        platform TEXT NOT NULL,
        architecture TEXT NOT NULL,
        install_path TEXT NOT NULL,
        executable_path TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('installing','installed','broken')),
        installed_at TEXT NOT NULL,
        manifest_json TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS installed_versions (
        version TEXT PRIMARY KEY,
        is_active INTEGER NOT NULL DEFAULT 0,
        last_launched_at TEXT
      );

      CREATE TABLE IF NOT EXISTS launcher_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS downloads (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        artifact_url TEXT NOT NULL,
        destination_path TEXT NOT NULL,
        expected_size_bytes INTEGER,
        expected_sha256 TEXT,
        downloaded_bytes INTEGER NOT NULL DEFAULT 0,
        etag TEXT,
        last_modified TEXT,
        state TEXT NOT NULL DEFAULT 'queued',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS worlds (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        folder_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        last_played_at TEXT
      );

      CREATE TABLE IF NOT EXISTS backups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        world_id INTEGER NOT NULL REFERENCES worlds(id) ON DELETE CASCADE,
        backup_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS launch_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        version TEXT NOT NULL,
        launched_at TEXT NOT NULL,
        exit_code INTEGER,
        exit_reason TEXT,
        runtime_type TEXT NOT NULL,
        runtime_details TEXT
      );

      CREATE TABLE IF NOT EXISTS runtimes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vendor TEXT NOT NULL,
        runtime_version TEXT NOT NULL,
        java_major_version INTEGER NOT NULL,
        platform TEXT NOT NULL,
        architecture TEXT NOT NULL,
        install_path TEXT NOT NULL UNIQUE,
        java_executable_path TEXT NOT NULL,
        installed_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `,
  },
];

export function applyMigrations(db: LauncherDatabase): void {
  db.run(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       id INTEGER PRIMARY KEY,
       name TEXT NOT NULL,
       applied_at TEXT NOT NULL
     );`
  );
  const applied = new Set(
    db.all<{ id: number }>("SELECT id FROM schema_migrations").map((r) => r.id)
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    db.transaction(() => {
      db.exec(migration.sql);
      db.run(
        "INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)",
        migration.id,
        migration.name,
        new Date().toISOString()
      );
    });
  }
}
