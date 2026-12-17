/// <reference types="vite/client" />

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const component: DefineComponent<Record<string, never>, Record<string, never>, any>;
  export default component;
}

interface AtlasCraftBridge {
  appGetState: () => Promise<IpcResult>;
  catalogRefresh: () => Promise<IpcResult>;
  installVersion: (version: string) => Promise<IpcResult>;
  launchVersion: (version: string) => Promise<IpcResult>;
  removeVersion: (version: string) => Promise<IpcResult>;
  listWorlds: () => Promise<IpcResult>;
  openWorldFolder: (name: string) => Promise<IpcResult>;
  backupWorld: (name: string) => Promise<IpcResult>;
  restoreWorld: (name: string) => Promise<IpcResult>;
  listDownloads: () => Promise<IpcResult>;
  pauseDownload: (downloadId: string) => Promise<IpcResult>;
  resumeDownload: (downloadId: string) => Promise<IpcResult>;
  retryDownload: (downloadId: string) => Promise<IpcResult>;
  getSettings: () => Promise<IpcResult>;
  setSetting: (key: string, value: string) => Promise<IpcResult>;
  getDiagnostics: () => Promise<IpcResult>;
  exportDiagnostics: () => Promise<IpcResult>;
  checkLauncherUpdate: () => Promise<IpcResult>;
  performLauncherUpdate: () => Promise<IpcResult>;
  onDownloadProgress: (callback: (progress: unknown) => void) => () => void;
  onGameExited: (callback: (info: unknown) => void) => () => void;
}

interface IpcResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

interface Window {
  atlascraft?: AtlasCraftBridge;
}
