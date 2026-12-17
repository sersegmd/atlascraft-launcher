import { DatabaseSync } from "node:sqlite";

/**
 * Thin async-friendly wrapper over Node's built-in SQLite binding.
 * SQLite stores metadata and references only; large game files and
 * worlds remain on the filesystem (spec §9).
 */
export class LauncherDatabase {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(filePath: string) {
    this.db = new DatabaseSync(filePath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
  }

  run(sql: string, ...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint } {
    return this.db.prepare(sql).run(...(params as never[])) as {
      changes: number | bigint;
      lastInsertRowid: number | bigint;
    };
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
    return this.db.prepare(sql).get(...(params as never[])) as T | undefined;
  }

  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    return this.db.prepare(sql).all(...(params as never[])) as T[];
  }

  transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const result = fn();
      this.db.exec("COMMIT;");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  close(): void {
    if (!this.closed) {
      this.db.close();
      this.closed = true;
    }
  }
}
