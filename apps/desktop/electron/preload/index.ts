import { contextBridge, ipcRenderer } from "electron";
import { IPC } from "../main/ipc-channels.js";

/**
 * Preload API (spec §12): exposes only explicitly approved application
 * operations through contextBridge. No raw ipcRenderer, no Node APIs.
 */
const api = {
  appGetState: () => ipcRenderer.invoke(IPC.appGetState),
  catalogRefresh: () => ipcRenderer.invoke(IPC.catalogRefresh),

  installVersion: (version: string) => ipcRenderer.invoke(IPC.installVersion, { version }),
  launchVersion: (version: string) => ipcRenderer.invoke(IPC.launchVersion, { version }),
  removeVersion: (version: string) => ipcRenderer.invoke(IPC.removeVersion, { version }),

  listWorlds: () => ipcRenderer.invoke(IPC.listWorlds),
  openWorldFolder: (name: string) => ipcRenderer.invoke(IPC.openWorldFolder, { name }),
  backupWorld: (name: string) => ipcRenderer.invoke(IPC.backupWorld, { name }),
  restoreWorld: (name: string) => ipcRenderer.invoke(IPC.restoreWorld, { name }),

  listDownloads: () => ipcRenderer.invoke(IPC.listDownloads),
  pauseDownload: (downloadId: string) => ipcRenderer.invoke(IPC.pauseDownload, { downloadId }),
  resumeDownload: (downloadId: string) => ipcRenderer.invoke(IPC.resumeDownload, { downloadId }),
  retryDownload: (downloadId: string) => ipcRenderer.invoke(IPC.retryDownload, { downloadId }),

  getSettings: () => ipcRenderer.invoke(IPC.getSettings),
  setSetting: (key: string, value: string) => ipcRenderer.invoke(IPC.setSetting, { key, value }),

  getDiagnostics: () => ipcRenderer.invoke(IPC.getDiagnostics),
  exportDiagnostics: () => ipcRenderer.invoke(IPC.exportDiagnostics),

  checkLauncherUpdate: () => ipcRenderer.invoke(IPC.checkLauncherUpdate),
  performLauncherUpdate: () => ipcRenderer.invoke(IPC.performLauncherUpdate),

  // Main → renderer event subscriptions (scoped listeners only).
  onDownloadProgress: (callback: (progress: unknown) => void) => {
    const listener = (_event: unknown, progress: unknown) => callback(progress);
    ipcRenderer.on(IPC.downloadProgress, listener);
    return () => ipcRenderer.removeListener(IPC.downloadProgress, listener);
  },
  onGameExited: (callback: (info: unknown) => void) => {
    const listener = (_event: unknown, info: unknown) => callback(info);
    ipcRenderer.on(IPC.gameExited, listener);
    return () => ipcRenderer.removeListener(IPC.gameExited, listener);
  },
} as const;

contextBridge.exposeInMainWorld("atlascraft", api);

export type AtlasCraftApi = typeof api;
