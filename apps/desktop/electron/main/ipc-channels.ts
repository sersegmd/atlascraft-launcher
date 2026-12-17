/**
 * Restricted IPC channel allowlist (spec §12).
 * Only these channels are registered in the Main process and exposed via the
 * Preload bridge. Every channel validates its input payload with zod.
 */
export const IPC = {
  appGetState: "app:getState",
  catalogRefresh: "catalog:refresh",
  installVersion: "versions:install",
  launchVersion: "versions:launch",
  removeVersion: "versions:remove",
  listWorlds: "worlds:list",
  openWorldFolder: "worlds:open",
  backupWorld: "worlds:backup",
  restoreWorld: "worlds:restore",
  listDownloads: "downloads:list",
  pauseDownload: "downloads:pause",
  resumeDownload: "downloads:resume",
  retryDownload: "downloads:retry",
  getSettings: "settings:get",
  setSetting: "settings:set",
  getDiagnostics: "diagnostics:get",
  exportDiagnostics: "diagnostics:export",
  checkLauncherUpdate: "update:check",
  performLauncherUpdate: "update:perform",
  downloadProgress: "download:progress", // main → renderer events
  gameExited: "game:exited", // main → renderer events
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];
