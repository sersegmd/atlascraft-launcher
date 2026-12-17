import { defineStore } from "pinia";
import { ref, computed } from "vue";
import type { DownloadProgress } from "@atlascraft/shared";

/* ------------------------- Bridge / mock adapter ------------------------- */

interface AppState {
  launcherVersion: string;
  connectionStatus: string;
  installedVersions: string[];
  activeVersion: string | null;
  latestAvailableVersion: string | null;
  releaseNotes: string;
}

const MOCK_DELAY = 150;

const mockBridge: AtlasCraftBridge = {
  appGetState: () =>
    respond({
      launcherVersion: "1.0.0",
      connectionStatus: "offline (mock)",
      installedVersions: ["1.0.0"],
      activeVersion: "1.0.0",
      latestAvailableVersion: "1.0.0",
      releaseNotes: "Initial AtlasCraft release. Mock preview data.",
    }),
  catalogRefresh: () => respond({ latestVersion: "1.0.0", releases: [] }),
  installVersion: (version: string) => respond({ version, bytesDownloaded: 0, resumed: false }),
  launchVersion: (version: string) => respond({ started: true, command: `mock launch ${version}` }),
  removeVersion: (version: string) => respond({ removed: version }),
  listWorlds: () =>
    respond([
      {
        id: 1,
        name: "First Steps",
        folderPath: "user-data/worlds/first-steps",
        sizeBytes: 12_500_000,
        createdAt: "2026-01-01T00:00:00Z",
        lastPlayedAt: null,
      },
    ]),
  openWorldFolder: (name: string) => respond({ folderPath: `user-data/worlds/${name}` }),
  backupWorld: (name: string) => respond({ backupPath: `user-data/backups/${name}.zip`, sizeBytes: 0 }),
  restoreWorld: (name: string) => respond({ restored: name }),
  listDownloads: () => respond([]),
  pauseDownload: (downloadId: string) => respond({ downloadId, state: "paused" }),
  resumeDownload: (downloadId: string) => respond({ downloadId, state: "downloading" }),
  retryDownload: (downloadId: string) => respond({ downloadId, state: "queued" }),
  getSettings: () =>
    respond({
      distributionRootUrl: "https://updates.example.com/",
      language: "en",
      downloadThrottle: "unlimited",
      startupBehavior: "window",
    }),
  setSetting: (key: string, value: string) => respond({ key, value }),
  getDiagnostics: () =>
    respond({
      launcherVersion: "1.0.0",
      system: {
        platform: "linux",
        architecture: "x64",
        osRelease: "mock",
        totalMemoryBytes: 0,
        hostname: "mock",
        electronVersion: "mock",
      },
      installationVerification: [],
      downloadFailures: [],
      launchHistory: [],
      keySetVersion: 0,
    }),
  exportDiagnostics: () => respond({ reportPath: "launcher-data/logs/mock.json" }),
  checkLauncherUpdate: () => respond({ available: false, currentVersion: "1.0.0" }),
  performLauncherUpdate: () => respond({ staged: "mock" }),
  onDownloadProgress: () => () => {},
  onGameExited: () => () => {},
};

function respond<T>(result: T): Promise<IpcResult> {
  return new Promise((resolve) =>
    setTimeout(() => resolve({ ok: true, result: result as never }), MOCK_DELAY)
  );
}

/** Typed access to the preload bridge; falls back to mock data in plain dev. */
export const bridge: AtlasCraftBridge = window.atlascraft ?? mockBridge;

export async function call<T>(fn: () => Promise<IpcResult>): Promise<T> {
  const response = await fn();
  if (!response.ok) throw new Error(response.error ?? "IPC call failed");
  return response.result as T;
}

export function isInElectron(): boolean {
  return window.atlascraft !== undefined;
}

/* ------------------------------- Store ---------------------------------- */

export interface DownloadView {
  downloadId: string;
  label: string;
  state: string;
  bytesDownloaded: number;
  totalBytes: number;
  bytesPerSecond: number;
}

export const useLauncherStore = defineStore("launcher", () => {
  const state = ref<AppState | null>(null);
  const loading = ref(false);
  const error = ref<string | null>(null);
  const busyVersion = ref<string | null>(null);
  const activeDownloads = ref<Record<string, DownloadView>>({});

  const connectionStatus = computed(
    () => state.value?.connectionStatus ?? "unknown"
  );

  async function refresh(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      state.value = await call<AppState>(() => bridge.appGetState());
    } catch (err) {
      error.value = (err as Error).message;
    } finally {
      loading.value = false;
    }
  }

  async function install(version: string): Promise<void> {
    busyVersion.value = version;
    try {
      await call(() => bridge.installVersion(version));
      await refresh();
    } catch (err) {
      error.value = (err as Error).message;
    } finally {
      busyVersion.value = null;
    }
  }

  async function launch(version: string): Promise<void> {
    busyVersion.value = version;
    try {
      await call(() => bridge.launchVersion(version));
      await refresh();
    } catch (err) {
      error.value = (err as Error).message;
    } finally {
      busyVersion.value = null;
    }
  }

  async function remove(version: string): Promise<void> {
    busyVersion.value = version;
    try {
      await call(() => bridge.removeVersion(version));
      await refresh();
    } catch (err) {
      error.value = (err as Error).message;
    } finally {
      busyVersion.value = null;
    }
  }

  function applyProgress(progress: DownloadProgress): void {
    activeDownloads.value = {
      ...activeDownloads.value,
      [progress.downloadId]: {
        downloadId: progress.downloadId,
        label: progress.label,
        state: progress.state,
        bytesDownloaded: progress.bytesDownloaded,
        totalBytes: progress.totalBytes,
        bytesPerSecond: progress.bytesPerSecond,
      },
    };
    if (["completed", "failed", "cancelled"].includes(progress.state)) {
      setTimeout(() => {
        const next = { ...activeDownloads.value };
        delete next[progress.downloadId];
        activeDownloads.value = next;
      }, 4000);
    }
  }

  bridge.onDownloadProgress((progress) => applyProgress(progress as DownloadProgress));
  bridge.onGameExited(() => refresh());

  return {
    state,
    loading,
    error,
    busyVersion,
    activeDownloads,
    connectionStatus,
    refresh,
    install,
    launch,
    remove,
  };
});
